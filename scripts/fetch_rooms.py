#!/usr/bin/env python3
"""Build public/campuses/calpoly/rooms.json from Cal Poly's public facility data.

Sources (all on afd.calpoly.edu, Facilities Management & Development):
  - Building floor plan PDFs: one PDF per building, one page per floor, with
    room numbers and areas as text.
  - Facility spreadsheet (.xls): floors, gross square feet, occupancy date.
  - AutoCAD file list: one .dwg name per building floor, used as a floor count
    for buildings that have no PDF.

Downloads are cached in data/raw/floorplans/ (git-ignored, about 60 MB).

Needs: pip install pymupdf xlrd

Usage:
  python3 scripts/fetch_rooms.py            # download what is missing, then extract
  python3 scripts/fetch_rooms.py --offline  # extract from the cache only
"""
import collections, datetime, html, json, math, os, re, sys, time
import urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "data" / "raw" / "floorplans"
OUT = ROOT / "public" / "campuses" / "calpoly" / "rooms.json"

SITE = "https://afd.calpoly.edu"
PLANS_PAGE = SITE + "/facilities/campus-maps/building-floor-plans/"
CAD_PAGE = PLANS_PAGE + "autocad/"
SPACE_PAGE = SITE + "/facilities/planning-capital-projects/space-management/"
UA = {"User-Agent": "campus-map/0.1"}

ROOM = re.compile(r"^[A-Z]{0,2}\d{1,4}[A-Z]{0,2}$")
CODE = re.compile(r"^([A-Z0-9]{4})-([A-Z0-9]{2})$")
AREA = re.compile(r"^[\d,]+$")
TITLE_WORDS = re.compile(
    r"Floor|Basement|Mezzanine|Level|Page|FACILITIES|Space Data|Building \d|\"=|"
    r"January|February|March|April|May|June|July|August|September|October|November|December", re.I)
LEVEL_LABEL = re.compile(r"(Floor\s*\d+\w*|Basements?\b.*|Mezzanine\b.*|Ground Floor|Roof\b.*|Level\s*\w+)", re.I)
KINDS = {"S": "stairs", "E": "elevator", "C": "corridor"}


def get(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=90) as r:
        return r.read()


def download():
    (CACHE / "pdf").mkdir(parents=True, exist_ok=True)
    page = get(PLANS_PAGE).decode("utf-8", "ignore")
    (CACHE / "plans.html").write_text(page)
    (CACHE / "autocad.html").write_bytes(get(CAD_PAGE))
    space = get(SPACE_PAGE).decode("utf-8", "ignore")
    xls = re.search(r'href="([^"]+Facility_Spreadsheet_for_Web[^"]+\.xls)"', space)
    if xls:
        (CACHE / "facility.xls").write_bytes(get(SITE + urllib.parse.quote(html.unescape(xls.group(1)))))
    for link in sorted(set(re.findall(r'href="([^"]+\.pdf)"', page, flags=re.I))):
        path = urllib.parse.unquote(html.unescape(link))
        dest = CACHE / "pdf" / os.path.basename(path)
        if dest.exists() and dest.stat().st_size > 1000:
            continue
        try:
            body = get(SITE + urllib.parse.quote(path))
            if body[:4] == b"%PDF":
                dest.write_bytes(body)
                print("downloaded", dest.name)
        except Exception as e:
            print("failed", dest.name, e)
        time.sleep(0.3)


def plan_links():
    page = (CACHE / "plans.html").read_text() if (CACHE / "plans.html").exists() else ""
    out = {}
    for link in re.findall(r'href="([^"]+\.pdf)"', page, flags=re.I):
        path = urllib.parse.unquote(html.unescape(link))
        out[os.path.basename(path)] = SITE + urllib.parse.quote(path)
    return out


def short_from_code(code):
    """'0409-D0' -> '409D', 'S401-00' -> 'S401', '0101-00' -> '101'."""
    m = CODE.match(code)
    num, suf = m.group(1), m.group(2)
    num = num.lstrip("0") or "0"
    suf = suf.rstrip("0")
    return num + suf


def room_kind(n):
    m = re.match(r"^([SEC])\d{3}", n)
    return KINDS[m.group(1)] if m else None


def room_level(n):
    """Floor from the room number per the campus numbering standard, or None."""
    m = re.match(r"^(?:[SEC])?(B|M)?(\d)(\d{2})[A-Z]{0,2}$", n)
    if not m:
        return None
    return f"{m.group(1)}{m.group(2)}" if m.group(1) else m.group(2)


def extract_page(page):
    w, h = page.rect.width, page.rect.height
    title_boxes, label, title = [], None, None
    for b in page.get_text("blocks"):
        text = " ".join(b[4].split())
        if re.fullmatch(r"[\d,]+ SF", text):
            continue
        is_title = bool(TITLE_WORDS.search(text))
        # The page title sits in the title block, just above the footer lines.
        if 0.92 * h < b[1] < 0.96 * h and not re.search(r"FACILITIES|Space Data|\"=", text) and len(text) > 2:
            title, is_title = text, True
        if is_title:
            title_boxes.append(b[:4])
            m = LEVEL_LABEL.search(text)
            if m and b[1] > h * 0.6 and ":" not in text and (label is None or len(m.group(1)) > len(label)):
                label = m.group(1).strip()
    label = title or label
    if label and "=" in label:
        label = None

    def in_title(x, y):
        return any(x0 - 1 <= x <= x1 + 1 and y0 - 1 <= y <= y1 + 1 for x0, y0, x1, y1 in title_boxes)

    words = page.get_text("words")
    rooms, areas, coded = {}, [], set()
    for i, wd in enumerate(words):
        x, y, t = (wd[0] + wd[2]) / 2, (wd[1] + wd[3]) / 2, wd[4]
        nxt = words[i + 1][4] if i + 1 < len(words) else ""
        if AREA.match(t) and nxt == "SF":
            areas.append((x, y, int(t.replace(",", ""))))
        elif CODE.match(t) and re.search(r"\d", t):
            coded.add(short_from_code(t))
        elif ROOM.match(t) and re.search(r"\d", t) and not in_title(x, y):
            rooms.setdefault(t, (x, y))
    for n in coded:
        rooms.setdefault(n, None)
    # Stray one- and two-digit numbers (page numbers, dimensions) unless the
    # building really numbers its rooms that way.
    for n in [n for n in rooms if re.fullmatch(r"0|(19|20)\d\d", n)]:
        del rooms[n]
    tiny = [n for n in rooms if re.fullmatch(r"\d{1,2}", n)]
    if len(tiny) < 0.3 * len(rooms):
        for n in tiny:
            del rooms[n]

    pairs = []
    for n, pos in rooms.items():
        if pos:
            for j, (ax, ay, _) in enumerate(areas):
                d = math.hypot(ax - pos[0], ay - pos[1])
                if d < 45:
                    pairs.append((d, n, j))
    sf, used = {}, set()
    for d, n, j in sorted(pairs):
        if n in sf or j in used:
            continue
        sf[n] = areas[j][2]
        used.add(j)

    out = []
    for n, pos in rooms.items():
        r = {"n": n}
        if n in sf:
            r["sf"] = sf[n]
        if pos:
            r["x"], r["y"] = round(pos[0] / w, 3), round(pos[1] / h, 3)
        k = room_kind(n)
        if k:
            r["kind"] = k
        out.append(r)
    out.sort(key=lambda r: (re.sub(r"\D", "", r["n"]).zfill(5), r["n"]))
    return label, out


def majority_level(rooms):
    levels = collections.Counter(l for l in (room_level(r["n"]) for r in rooms if not r.get("kind")) if l)
    if not levels:
        return None
    lvl, n = levels.most_common(1)[0]
    return lvl if lvl != "0" and n >= 0.6 * sum(levels.values()) else None


def extract_plans():
    import pymupdf
    links = plan_links()
    out = {}
    for pdf in sorted((CACHE / "pdf").glob("*.pdf")):
        m = re.match(r"Building (\d{3}-[0-9A-Z]+)_(.+)\.pdf", pdf.name)
        if not m:
            continue
        key = m.group(1)
        doc = pymupdf.open(pdf)
        levels = []
        for i, page in enumerate(doc):
            label, rooms = extract_page(page)
            lvl = majority_level(rooms)
            level = {"label": label, "level": lvl, "page": i + 1, "rooms": rooms}
            if not page.get_text("words"):
                level["scanned"] = True  # image-only page: the floor exists but has no readable text
            levels.append(level)
        # A scanned page takes its floor from the numbered pages around it.
        for i, level in enumerate(levels):
            if level.get("scanned") and not level["level"]:
                for j in range(i + 1, len(levels)):
                    nxt = levels[j]["level"]
                    if nxt and nxt.isdigit() and int(nxt) - (j - i) >= 1:
                        level["level"] = str(int(nxt) - (j - i))
                        break
            if not level["label"]:
                lvl = level["level"]
                level["label"] = f"Floor {lvl}" if lvl and lvl.isdigit() else f"Page {level['page']}"
        entry = {"planName": m.group(2).replace("_", " ").strip(), "plan": links.get(pdf.name), "levels": levels}
        if key in out:
            entry["levels"] = out[key]["levels"] + levels
        out[key] = entry
    return out


def facility_sheet():
    path = CACHE / "facility.xls"
    if not path.exists():
        return {}
    import xlrd
    sh = xlrd.open_workbook(path).sheet_by_index(0)
    head = [str(c).strip() for c in sh.row_values(0)]
    col = {name: head.index(name) for name in ("Building", "Property Type", "Name", "Floors", "GSF", "Occupancy Date")}
    out = {}
    for r in range(1, sh.nrows):
        v = sh.row_values(r)
        key = str(v[col["Building"]]).strip()
        if not re.fullmatch(r"\d{3}-[0-9A-Z]+", key):
            continue
        rec = {"name": str(v[col["Name"]]).strip(), "type": str(v[col["Property Type"]]).strip()}
        if isinstance(v[col["Floors"]], float):
            rec["floors"] = int(v[col["Floors"]])
        if isinstance(v[col["GSF"]], float) and v[col["GSF"]] > 0:
            rec["gsf"] = int(v[col["GSF"]])
        occ = v[col["Occupancy Date"]]
        if isinstance(occ, float) and occ > 0:
            year = (datetime.date(1899, 12, 30) + datetime.timedelta(days=int(occ))).year
            if 1880 < year < 1970 or year >= 1971:
                rec["year"] = year
        out[key] = rec
    return out


def cad_floors():
    path = CACHE / "autocad.html"
    if not path.exists():
        return {}
    floors = collections.defaultdict(set)
    for key, n in re.findall(r"Building(\d{3}-[0-9A-Z]+)_[Ff]loor(\d+)", path.read_text(errors="ignore")):
        floors[key].add(int(n))
    return {k: max(v) for k, v in floors.items()}


def main():
    if "--offline" not in sys.argv:
        download()
    plans, sheet, cad = extract_plans(), facility_sheet(), cad_floors()
    buildings = {}
    for key in sorted(set(plans) | set(sheet) | set(cad)):
        b = dict(sheet.get(key, {}))
        if key in plans:
            b.setdefault("name", plans[key]["planName"])
            if plans[key]["plan"]:
                b["plan"] = plans[key]["plan"]
            b["levels"] = plans[key]["levels"]
        if "floors" not in b and key in cad:
            b["floors"] = cad[key]
        if not b.get("floors") and b.get("levels"):
            b["floors"] = len(b["levels"])
        buildings[key] = b
    OUT.write_text(json.dumps({
        "source": PLANS_PAGE,
        "generated": datetime.date.today().isoformat(),
        "buildings": buildings,
    }, ensure_ascii=False, separators=(",", ":")))
    with_rooms = [b for b in buildings.values() if b.get("levels")]
    rooms = sum(len(l["rooms"]) for b in with_rooms for l in b["levels"])
    print(f"{len(buildings)} facilities, {sum(1 for b in buildings.values() if b.get('floors'))} with a floor count")
    print(f"{len(with_rooms)} with room data: {sum(len(b['levels']) for b in with_rooms)} floors, {rooms} rooms")
    print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
