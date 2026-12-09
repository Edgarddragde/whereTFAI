#!/usr/bin/env python3
"""Place the floor plans on the map.

For every building that has both a floor plan PDF and a footprint on the map,
find the rotation and position that makes the plan's outline cover the
footprint, then:

  - add `t` (page fraction -> lon/lat transform) and `fit` to each level in
    public/campuses/calpoly/rooms.json
  - write the plan's wall lines to public/campuses/calpoly/indoor/<code>.json

Run scripts/fetch_rooms.py first. Needs: pip install pymupdf numpy scipy

Usage:
  python3 scripts/align_rooms.py                # all buildings
  python3 scripts/align_rooms.py 035-0 052-0    # only these
  python3 scripts/align_rooms.py --debug DIR    # also write overlay PNGs to DIR
"""
import json, math, re, sys
from pathlib import Path

import numpy as np
import pymupdf
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
PACK = ROOT / "public" / "campuses" / "calpoly"
PDFS = ROOT / "data" / "raw" / "floorplans" / "pdf"
INDOOR = PACK / "indoor"

M_PER_DEG = 111194.93
FT = 0.3048
ZOOM = 2            # render scale used to trace the plan outline
MIN_FIT = 0.55      # below this overlap the placement is not trusted
MIN_WALL_M = 0.3    # shorter wall pieces are dropped to keep files small


# ---------- map footprints ----------

def footprints():
    out = {}
    geo = json.load(open(PACK / "map.geojson"))
    for f in geo["features"]:
        p = f["properties"]
        if p.get("kind") == "building" and p.get("number"):
            out.setdefault(p["number"], []).append(f["geometry"]["coordinates"][0])
    return out


def to_local(rings):
    pts = np.array([c for r in rings for c in r])
    lon0, lat0 = pts[:, 0].mean(), pts[:, 1].mean()
    kx = M_PER_DEG * math.cos(math.radians(lat0))
    local = [np.column_stack(((np.array(r)[:, 0] - lon0) * kx, (np.array(r)[:, 1] - lat0) * M_PER_DEG)) for r in rings]
    return local, (lon0, lat0, kx)


def raster_polygons(polys, G, r):
    """Even-odd fill of polygons (metres, centred) into a GxG grid of r-metre cells."""
    idx = (np.arange(G) - G / 2 + 0.5) * r
    X, Y = np.meshgrid(idx, idx)
    mask = np.zeros((G, G), bool)
    for poly in polys:
        inside = np.zeros((G, G), bool)
        x0, y0 = poly[:-1, 0], poly[:-1, 1]
        x1, y1 = poly[1:, 0], poly[1:, 1]
        for a, b, c, d in zip(x0, y0, x1, y1):
            if b == d:
                continue
            cross = ((b > Y) != (d > Y)) & (X < (c - a) * (Y - b) / (d - b) + a)
            inside ^= cross
        mask |= inside
    return mask


# ---------- plan outline ----------

def plan_scale(page):
    """Metres per PDF point, from the title block scale such as 1"=35'."""
    m = re.search(r'1"\s*=\s*(\d+(?:\.\d+)?)\s*\'', page.get_text())
    return float(m.group(1)) * FT / 72 if m else None


WALL_LAYERS = {"A-WALL", "A-GLAZ", "A-SWAL", "A-WALL-PATT"}
SHAPE_LAYERS = WALL_LAYERS | {"A-DOOR", "A-DOR", "A-FLOR", "A-COLS", "A-GLAZ-SILL"}
NOISE_LAYERS = re.compile(r"Title Block|TEXT|Key Plan|A-SITE|AREA|IDEN|PS_TB|FURN|Capacity|ROOF|EQPM|FIXT", re.I)


def page_lines(page):
    """All straight pieces of the drawing, grouped by CAD layer: {layer: [(x0, y0, x1, y1)]}."""
    out = {}
    for path in page.get_drawings():
        segs = out.setdefault(path.get("layer") or "", [])
        for item in path["items"]:
            kind = item[0]
            if kind == "l":
                segs.append((item[1].x, item[1].y, item[2].x, item[2].y))
            elif kind in ("re", "qu"):
                r = item[1]
                c = [(r.x0, r.y0), (r.x1, r.y0), (r.x1, r.y1), (r.x0, r.y1)] if kind == "re" else \
                    [(r.ul.x, r.ul.y), (r.ur.x, r.ur.y), (r.lr.x, r.lr.y), (r.ll.x, r.ll.y)]
                for k in range(4):
                    segs.append(c[k] + c[(k + 1) % 4])
            elif kind == "c":
                p0, p1, p2, p3 = item[1:5]
                prev = (p0.x, p0.y)
                for k in range(1, 7):
                    t = k / 6
                    a, b, c2, d = (1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3
                    cur = (a * p0.x + b * p1.x + c2 * p2.x + d * p3.x, a * p0.y + b * p1.y + c2 * p2.y + d * p3.y)
                    segs.append(prev + cur)
                    prev = cur
    return out


def building_layers(lines):
    """Layers that describe the building itself. Plans without CAD layers fall back to everything but text."""
    if any(l in WALL_LAYERS for l in lines):
        return [l for l in lines if l in SHAPE_LAYERS], [l for l in lines if l in WALL_LAYERS]
    rest = [l for l in lines if not NOISE_LAYERS.search(l)]
    return rest, rest


def poly_area(polys):
    return sum(abs(float(np.sum(p[:-1, 0] * p[1:, 1] - p[1:, 0] * p[:-1, 1]))) / 2 for p in polys)


def guess_scale(page, lines, polys):
    """For plans with no printed scale: the scale that makes the drawing as big as the footprint."""
    masks = silhouette(page, lines)
    if not masks:
        return None
    area_pt = masks[0].sum() / ZOOM ** 2
    return math.sqrt(poly_area(polys) / area_pt) if area_pt else None


def silhouette(page, lines):
    """Filled outline of the building as a boolean image at ZOOM px per point."""
    W, H = page.rect.width, page.rect.height
    shape_layers, _ = building_layers(lines)
    doc = pymupdf.open()
    pg = doc.new_page(width=W, height=H)
    sh = pg.new_shape()
    n = 0
    for layer in shape_layers:
        for x0, y0, x1, y1 in lines[layer]:
            if max(y0, y1) > 0.885 * H or math.hypot(x1 - x0, y1 - y0) > 0.6 * H:
                continue  # title block, page frame
            sh.draw_line((x0, y0), (x1, y1))
            n += 1
    if not n:
        return None
    sh.finish(color=(0, 0, 0), width=0.5)
    sh.commit()
    pix = pg.get_pixmap(matrix=pymupdf.Matrix(ZOOM, ZOOM), colorspace=pymupdf.csGRAY, alpha=False)
    ink = np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width) < 200
    if not ink.any():
        return None
    ys, xs = np.nonzero(ink)
    box = max(1, np.ptp(ys) * np.ptp(xs))
    filled = None
    for grow in (5, 12, 22):   # close door gaps; larger gaps need more
        closed = ndimage.binary_dilation(ink, iterations=grow)
        filled = ndimage.binary_erosion(ndimage.binary_fill_holes(closed), iterations=grow)
        if filled.sum() > 0.3 * box:
            break
    filled = ndimage.binary_opening(filled, iterations=3)
    lab, n = ndimage.label(filled)
    if not n:
        return None
    sizes = ndimage.sum(filled, lab, range(1, n + 1))
    keep = [i + 1 for i, v in enumerate(sizes) if v >= 0.15 * sizes.max()]
    masks = [np.isin(lab, keep)]
    if len(keep) > 1:   # several drawings on one page: each may be the building on its own
        masks += [lab == k for k in sorted(keep, key=lambda k: -sizes[k - 1])[:4]]
    return masks


def mask_points(mask, s, spacing):
    """Sample the outline mask as points in metres (x east, y north), centred."""
    step = max(1, int(round(spacing / (s / ZOOM))))
    ys, xs = np.nonzero(mask[::step, ::step])
    x_pt, y_pt = xs * step / ZOOM, ys * step / ZOOM
    cx, cy = x_pt.mean(), y_pt.mean()
    return np.column_stack(((x_pt - cx) * s, -(y_pt - cy) * s)), (cx, cy)


def rotate(pts, deg):
    t = math.radians(deg)
    c, s = math.cos(t), math.sin(t)
    return np.column_stack((c * pts[:, 0] - s * pts[:, 1], s * pts[:, 0] + c * pts[:, 1]))


def bin_points(pts, G, r):
    ij = np.floor(pts / r + G / 2).astype(int)
    ok = (ij >= 0).all(1) & (ij < G).all(1)
    m = np.zeros((G, G), bool)
    m[ij[ok, 1], ij[ok, 0]] = True
    return ndimage.binary_closing(m, iterations=1)


def best_shift(O_fft, O_area, P):
    """Shift of P that maximises overlap with O. Returns (iou, cover, dx_cells, dy_cells)."""
    G = P.shape[0]
    corr = np.fft.irfft2(O_fft * np.conj(np.fft.rfft2(P)), s=P.shape)
    k = np.unravel_index(np.argmax(corr), corr.shape)
    ov = corr[k]
    area = P.sum()
    dy = k[0] - G if k[0] > G / 2 else k[0]
    dx = k[1] - G if k[1] > G / 2 else k[1]
    return ov / (area + O_area - ov), ov / max(area, 1), dx, dy


def search(O, pts, G, r, angles):
    O_fft, O_area = np.fft.rfft2(O), O.sum()
    best = None
    for a in angles:
        iou, cover, dx, dy = best_shift(O_fft, O_area, bin_points(rotate(pts, a), G, r))
        if best is None or iou > best[0]:
            best = (iou, cover, a, dx, dy)
    return best


def turn_cost(angle):
    """Plans are drawn roughly north-up or turned a quarter clockwise; rank other turns lower."""
    return min(abs((angle - 15 + 180) % 360 - 180), abs((angle - 280 + 180) % 360 - 180))


def align_mask(mask, polys, s, angle_hint):
    extent = max(np.ptp(np.vstack(polys), axis=0).max(), np.ptp(np.nonzero(mask)[0]) * s / ZOOM, np.ptp(np.nonzero(mask)[1]) * s / ZOOM)
    r = max(0.5, extent * 2.4 / 512)
    G = 512
    O = raster_polygons(polys, G, r)
    pts, centre = mask_points(mask, s, r * 0.6)
    if angle_hint is None:
        coarse = search(O, pts, G, r, np.arange(0, 360, 3))
        fine = search(O, pts, G, r, coarse[2] + np.arange(-3, 3.01, 0.5))
        # A symmetric outline fits equally well turned around.
        options = [fine]
        for turn in (90, 180, 270):
            alt = search(O, pts, G, r, fine[2] + turn + np.arange(-1, 1.01, 0.5))
            if alt[0] > fine[0] - 0.03:
                options.append(alt)
        best = min(options, key=lambda o: turn_cost(o[2] % 360))
        unsure = len(options) > 1
    else:
        best = search(O, pts, G, r, angle_hint + np.arange(-1.5, 1.51, 0.5))
        unsure = False
    iou, cover, angle, dx, dy = best
    return {"unsure": unsure, "iou": float(iou), "cover": float(cover), "angle": float(angle % 360), "shift": (dx * r, dy * r), "centre": centre, "mask": mask}


def align_page(page, lines, polys, s, angle_hint=None):
    """Best placement over every drawing on the page and every footprint piece."""
    masks = [m for m in (silhouette(page, lines) or []) if m.sum() >= 400]
    targets = [polys] + ([[p] for p in polys] if len(polys) > 1 else [])
    best = None
    for mask in masks:
        for target in targets:
            fit = align_mask(mask, target, s, angle_hint)
            if best is None or fit["iou"] > best["iou"] + 0.02:
                best = fit
    return best


def transform(page, s, fit, origin):
    """6 numbers mapping page fractions (u, v) to lon/lat: lon = a*u + b*v + c, lat = d*u + e*v + f."""
    W, H = page.rect.width, page.rect.height
    lon0, lat0, kx = origin
    t = math.radians(fit["angle"])
    c, sn = math.cos(t), math.sin(t)
    cx, cy = fit["centre"]
    tx, ty = fit["shift"]
    # metres east/north of the footprint origin as a function of (u, v)
    ax, bx, cx0 = c * s * W, sn * s * H, -c * s * cx - sn * s * cy + tx
    ay, by, cy0 = sn * s * W, -c * s * H, -sn * s * cx + c * s * cy + ty
    return [ax / kx, bx / kx, lon0 + cx0 / kx, ay / M_PER_DEG, by / M_PER_DEG, lat0 + cy0 / M_PER_DEG]


# ---------- wall lines ----------

def wall_segments(page, lines, mask, s):
    """Wall lines inside the outline, as flat ints: page fractions x 10000, four per segment."""
    W, H = page.rect.width, page.rect.height
    near = ndimage.binary_dilation(mask, iterations=8)
    min_pt = MIN_WALL_M / s

    def inside(x, y):
        x, y = int(x * ZOOM), int(y * ZOOM)
        return 0 <= y < near.shape[0] and 0 <= x < near.shape[1] and near[y, x]

    seen, out = set(), []
    for layer in building_layers(lines)[1]:
        for x0, y0, x1, y1 in lines[layer]:
            if math.hypot(x1 - x0, y1 - y0) < min_pt or not (inside(x0, y0) and inside(x1, y1)):
                continue
            key = tuple(round(v * 10000) for v in (x0 / W, y0 / H, x1 / W, y1 / H))
            if key in seen or key[2:] + key[:2] in seen:
                continue
            seen.add(key)
            out.extend(key)
    return out


# ---------- stacking floors ----------

def shared_points(level):
    """Stairs and elevators, keyed without the floor digit: they line up between floors."""
    out = {}
    for r in level["rooms"]:
        m = re.match(r"^([SE])(?:B|M)?\d(\d{2}[A-Z]?)$", r["n"])
        if m and "x" in r:
            out[m.group(1) + m.group(2)] = (r["x"], r["y"])
    return out


def stack_shift(ref_level, level):
    """Offset (in page fractions) that puts this level's stairs/elevators over the reference level's."""
    a, b = shared_points(ref_level), shared_points(level)
    keys = sorted(set(a) & set(b))
    if len(keys) < 2:
        return None
    d = np.array([[a[k][0] - b[k][0], a[k][1] - b[k][1]] for k in keys])
    med = np.median(d, axis=0)
    if np.abs(d - med).max(axis=1).mean() > 0.02:
        return None
    return float(med[0]), float(med[1])


def inside_fraction(mask, t, rings):
    """Share of the plan outline that lands inside the map footprint under transform t."""
    ys, xs = np.nonzero(mask)
    step = max(1, len(xs) // 4000)
    u, v = xs[::step] / mask.shape[1], ys[::step] / mask.shape[0]
    lon = t[0] * u + t[1] * v + t[2]
    lat = t[3] * u + t[4] * v + t[5]
    hit = np.zeros(len(u), bool)
    for ring in rings:
        r = np.array(ring)
        inside = np.zeros(len(u), bool)
        for (a, b), (c, d) in zip(r[:-1], r[1:]):
            if b == d:
                continue
            inside ^= ((b > lat) != (d > lat)) & (lon < (c - a) * (lat - b) / (d - b) + a)
        hit |= inside
    return float(hit.mean()) if len(u) else 0.0


# ---------- debug ----------

def debug_image(path, page, t, rings):
    """Plan drawn in red over the footprint in blue, in map space."""
    pix = page.get_pixmap(matrix=pymupdf.Matrix(1, 1), colorspace=pymupdf.csGRAY, alpha=False)
    ink = np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width) < 200
    ink[int(0.885 * ink.shape[0]):] = False
    ys, xs = np.nonzero(ink)
    u, v = xs / pix.width, ys / pix.height
    lon = t[0] * u + t[1] * v + t[2]
    lat = t[3] * u + t[4] * v + t[5]
    allr = np.vstack([np.array(r) for r in rings])
    lo0, la0, lo1, la1 = allr[:, 0].min(), allr[:, 1].min(), allr[:, 0].max(), allr[:, 1].max()
    pad = 0.25 * max(lo1 - lo0, la1 - la0)
    lo0, la0, lo1, la1 = lo0 - pad, la0 - pad, lo1 + pad, la1 + pad
    S = 700
    kx = math.cos(math.radians(la0))
    sc = S / max((lo1 - lo0) * kx, la1 - la0)
    doc = pymupdf.open()
    pg = doc.new_page(width=S, height=S)
    for r in rings:
        pts = [((x - lo0) * kx * sc, S - (y - la0) * sc) for x, y in r]
        pg.draw_polyline(pts, color=(0, 0.3, 1), width=2)
    img = np.full((S, S, 3), 255, np.uint8)
    px = ((lon - lo0) * kx * sc).astype(int)
    py = (S - (lat - la0) * sc).astype(int)
    ok = (px >= 0) & (px < S) & (py >= 0) & (py < S)
    img[py[ok], px[ok]] = (220, 40, 40)
    pm = pymupdf.Pixmap(pymupdf.csRGB, S, S, img.tobytes(), False)
    pg.insert_image(pg.rect, pixmap=pm, overlay=False)
    pg.get_pixmap().save(path)


# ---------- main ----------

def main():
    args = sys.argv[1:]
    debug = None
    if "--debug" in args:
        i = args.index("--debug")
        debug = Path(args[i + 1])
        debug.mkdir(parents=True, exist_ok=True)
        del args[i:i + 2]
    data = json.load(open(PACK / "rooms.json"))
    buildings = data["buildings"]
    feet = footprints()
    INDOOR.mkdir(exist_ok=True)
    pdfs = {}
    for pdf in PDFS.glob("*.pdf"):
        m = re.match(r"Building (\d{3}-[0-9A-Z]+)_", pdf.name)
        if m:
            pdfs.setdefault(m.group(1), pdf)

    placed = tried = 0
    for key in sorted(args or buildings):
        b = buildings.get(key)
        if not b or not b.get("levels") or key not in feet or key not in pdfs:
            continue
        polys, origin = to_local(feet[key])
        doc = pymupdf.open(pdfs[key])
        levels = [l for l in b["levels"] if not l.get("scanned")]
        for l in b["levels"]:
            l.pop("t", None); l.pop("fit", None); l.pop("unsure", None); l.pop("walls", None)
        b.pop("placement", None)
        fits, lines = {}, {}
        scale = next((v for v in (plan_scale(doc[l["page"] - 1]) for l in levels) if v), None)
        guessed = scale is None
        for l in levels:
            page = doc[l["page"] - 1]
            lines[l["page"]] = page_lines(page)
            s = plan_scale(page) or scale
            if not s:
                # No scale printed anywhere: size the biggest floor to the footprint, then reuse it.
                best = None
                for other in levels:
                    op = doc[other["page"] - 1]
                    g = guess_scale(op, page_lines(op), polys)
                    if g:
                        for factor in (0.92, 1.0, 1.08):
                            fit = align_page(op, page_lines(op), polys, g * factor)
                            if fit and (best is None or fit["iou"] > best[0]):
                                best = (fit["iou"], g * factor)
                scale = s = best[1] if best else None
            if not s:
                continue
            fits[l["page"]] = (s, align_page(page, lines[l["page"]], polys, s))
        fits = {p: v for p, v in fits.items() if v[1]}
        if not fits:
            continue
        tried += 1
        ref_page = max(fits, key=lambda p: fits[p][1]["iou"])
        ref_s, ref_fit = fits[ref_page]
        b["placement"] = {"overlap": round(ref_fit["iou"], 2), "turn": round(ref_fit["angle"], 1), "ok": ref_fit["iou"] >= MIN_FIT}
        if guessed:
            b["placement"]["scale"] = "estimated"
        if ref_fit["iou"] < MIN_FIT:
            print(f"{key}: no confident placement (best overlap {ref_fit['iou']:.2f})")
            if debug:
                debug_image(str(debug / f"FAIL_{key}_p{ref_page}.png"), doc[ref_page - 1], transform(doc[ref_page - 1], ref_s, ref_fit, origin), feet[key])
            (INDOOR / f"{key}.json").unlink(missing_ok=True)
            continue
        ref_level = next(l for l in levels if l["page"] == ref_page)
        ref_t = transform(doc[ref_page - 1], ref_s, ref_fit, origin)
        walls, notes = {}, []
        for l in levels:
            page = doc[l["page"] - 1]
            if l["page"] not in fits:
                continue
            s, fit = fits[l["page"]]
            if l is ref_level:
                t, how = ref_t, "outline"
            else:
                shift = stack_shift(ref_level, l) if abs(s - ref_s) < 1e-9 else None
                t = None
                if shift:
                    # same sheet layout moved by (du, dv): reuse the reference transform
                    a, b2, c, d, e, f = ref_t
                    t = [a, b2, c + a * shift[0] + b2 * shift[1], d, e, f + d * shift[0] + e * shift[1]]
                    how = "stairs"
                    if inside_fraction(fit["mask"], t, feet[key]) < 0.8:
                        t = None   # stairs matched the wrong pair: fall back to the outline
                if t is None:
                    fit = align_page(page, lines[l["page"]], polys, s, angle_hint=ref_fit["angle"])
                    if not fit or fit["cover"] < 0.8:
                        notes.append(f"{l['label']} skipped")
                        continue
                    t, how = transform(page, s, fit, origin), "outline"
            l["t"] = [float(f"{v:.9g}") for v in t]
            l["fit"] = how
            if ref_fit["unsure"]:
                l["unsure"] = True
            walls[str(l["page"])] = wall_segments(page, lines[l["page"]], fit["mask"], s)
            l["walls"] = len(walls[str(l["page"])]) // 4
            if debug:
                debug_image(str(debug / f"{key}_p{l['page']}.png"), page, t, feet[key])
        (INDOOR / f"{key}.json").write_text(json.dumps({"levels": walls}, separators=(",", ":")))
        placed += 1
        print(f"{key}: overlap {ref_fit['iou']:.2f} turn {ref_fit['angle']:.1f}{' UNSURE' if ref_fit['unsure'] else ''} levels {len(walls)}/{len(levels)} {' | '.join(notes)}")

    PACK.joinpath("rooms.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
    total = sum(f.stat().st_size for f in INDOOR.glob("*.json"))
    print(f"placed {placed} of {tried} buildings; indoor files {total // 1024} KB")


if __name__ == "__main__":
    main()
