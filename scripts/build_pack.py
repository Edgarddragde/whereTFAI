#!/usr/bin/env python3
"""Build the shippable campus pack from the raw/enriched data.

  data/raw/campus.enriched.geojson  ->  public/campuses/<campus>/map.geojson

Trims coordinate precision (6 dp ~ 0.1 m), drops unused props, cleans display
names, drops off-campus buildings and paths (see EXCLUDE and the boundary rule
below, using data/raw/campus_boundary.json), and prints the bounds to paste into
campus.json.

Usage: python3 scripts/build_pack.py [campus] [source.geojson]
"""
import json, math, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
campus = sys.argv[1] if len(sys.argv) > 1 else "calpoly"
src = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "data" / "raw" / "campus.enriched.geojson"
dest = ROOT / "public" / "campuses" / campus / "map.geojson"


def load_boundary(campus):
    """Official campus outline (OSM amenity=university), or None if this campus has none."""
    path = ROOT / "data" / "raw" / ("campus_boundary.json" if campus == "calpoly" else f"{campus}_boundary.json")
    return json.load(open(path))["coordinates"][0] if path.exists() else None


def in_ring(pt, ring):
    x, y = pt
    inside = False
    for i in range(len(ring)):
        (xi, yi), (xj, yj) = ring[i], ring[i - 1]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            inside = not inside
    return inside


def touches(ring, boundary):
    return boundary is None or any(in_ring(p, boundary) for p in ring)


def distance_to(ring, boundary):
    """Metres from the nearest corner of ring to the boundary line."""
    if boundary is None:
        return 0
    kx = 111195 * math.cos(math.radians(boundary[0][1]))
    best = math.inf
    for px, py in ring:
        for (x1, y1), (x2, y2) in zip(boundary[:-1], boundary[1:]):
            ax, ay, bx, by = (px - x1) * kx, (py - y1) * 111195, (x2 - x1) * kx, (y2 - y1) * 111195
            t = max(0.0, min(1.0, (ax * bx + ay * by) / ((bx * bx + by * by) or 1)))
            best = min(best, math.hypot(ax - t * bx, ay - t * by))
    return best


def r6(c):
    return [round(c[0], 6), round(c[1], 6)]


def clean_name(name):
    """'57- Veterinary Hospital' -> 'Veterinary Hospital'; 'Mathematics and Science (38)' -> 'Mathematics and Science'."""
    n = name.strip()
    n = re.sub(r"\s*\(\d{1,3}-?[A-Z]?\)\s*$", "", n)
    stripped = re.sub(r"^\d{1,3}[A-Z]?\d?\s*-\s*", "", n)
    stripped = re.sub(r"^\d{3}[A-Z]\s+(?=\S)", "", stripped)   # "172A tsɨtkawayu" -> "tsɨtkawayu"
    n = stripped or n
    return re.sub(r"\s+", " ", n).strip()


# Per-campus fixes for numbers the automatic enrichment got wrong: name -> official code ("" clears a wrong one).
OVERRIDES = {
    "calpoly": {
        "Warren J. Baker Center": "180-0",              # was unnumbered
        "Dairy Science Methane Power Plant": "018-O",   # raw name "180-" is a typo for 18O
        "Frank E. Pilling Building": "014-0",
        "Orfalea College Of Business Building": "003-0",
        "Walter F. Dexter Building": "034-0",
        "Health and Counseling Services": "027-0",
        "Smith Alumni Center": "028-0",
        "Spanos Theatre": "044-0",
        "Robert E. Mott Physical Education": "042-0",
        "Engineering West: Architectural Engineering": "021-0",
        "Corporation Administration": "",               # name matching wrongly gave it Administration's 001-0
    }
}.get(campus, {})

# Map features to leave out by OSM id: mislabelled or off-campus shapes the boundary rule misses.
EXCLUDE = {
    "calpoly": {
        366848598,              # second "Administration" (001-0), 300 m off campus near Ferrini Road
        45637343, 205562856,    # unnamed sheds by North Santa Rosa Street
        205580623, 205580624,   # unnamed sheds by Highland Drive and Santa Rosa
        45630437,               # unnamed shed at California Boulevard and Highland Drive
        45600369,               # unnamed shed across the tracks from O'Neill Green
    }
}.get(campus, set())
NEAR_M = 150   # numbered buildings this close outside the boundary are kept (edge-of-campus facilities)

data = json.load(open(src))
boundary = load_boundary(campus)
dropped = 0
feats, xs, ys = [], [], []
for f in data["features"]:
    p, g = f["properties"], f["geometry"]
    kind = p.get("kind")
    if p.get("id") in EXCLUDE:
        dropped += 1
        continue
    if kind == "building" and not touches(g["coordinates"][0], boundary) and \
            (not p.get("number") or distance_to(g["coordinates"][0], boundary) > NEAR_M):
        dropped += 1   # off-campus: neighbouring houses and apartments
        continue
    if kind == "path" and not touches(g["coordinates"], boundary):
        dropped += 1   # sidewalks in the surrounding neighbourhoods
        continue
    if kind == "building":
        geom = {"type": "Polygon", "coordinates": [[r6(c) for c in ring] for ring in g["coordinates"]]}
        props = {"id": p["id"], "kind": kind, "name": clean_name(p.get("name") or ""),
                 "h": p.get("h", 8), "min_h": p.get("min_h", 0),
                 "bldg": p.get("bldg", ""), "number": p.get("number", "")}
        if props["name"] in OVERRIDES:
            props["number"] = OVERRIDES[props["name"]]
            props["bldg"] = str(int(re.match(r"\d+", props["number"]).group())) if props["number"] else ""
        for c in geom["coordinates"][0]:
            xs.append(c[0]); ys.append(c[1])
    elif kind == "path":
        geom = {"type": "LineString", "coordinates": [r6(c) for c in g["coordinates"]]}
        props = {"id": p["id"], "kind": kind, "highway": p.get("highway", "")}
        if p.get("name"):
            props["name"] = p["name"]
    elif kind == "entrance":
        geom = {"type": "Point", "coordinates": r6(g["coordinates"])}
        props = {"kind": kind, "etype": p.get("etype", "yes"), "bldg_id": p.get("bldg_id")}
    else:
        continue
    feats.append({"type": "Feature", "properties": props, "geometry": geom})

json.dump({"type": "FeatureCollection", "features": feats}, open(dest, "w"),
          ensure_ascii=False, separators=(",", ":"))
print(f"dropped {dropped} off-campus buildings and paths")
print(len(feats), "features ->", dest, f"({dest.stat().st_size // 1024} KB)")
print("bounds [w,s,e,n]:", [round(min(xs), 4), round(min(ys), 4), round(max(xs), 4), round(max(ys), 4)])
