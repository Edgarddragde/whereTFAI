#!/usr/bin/env python3
"""Fetch campus grounds from OpenStreetMap: lawns, parks, sports fields, courts,
the running track, water and pools.

Keeps only shapes that reach inside the campus boundary (data/raw/campus_boundary.json),
so city parks next to campus are left out.

Writes public/campuses/<campus>/grounds.geojson. Each feature has:
  id, kind (lawn | field | stadium | court | track | water | pool), name, sport

Usage: python3 scripts/fetch_grounds.py [campus]     (default: calpoly)
"""
import json, math, sys, time, urllib.parse, urllib.request
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]

LAWN = {"park", "garden", "common", "playground", "recreation_ground", "dog_park",
        "grass", "meadow", "grassland", "village_green"}
COURT_SPORTS = {"basketball", "tennis", "volleyball", "beachvolleyball", "handball", "american_handball",
                "pickleball", "racquetball", "squash", "padel", "rodeo", "equestrian", "skateboard", "netball"}
HARD_SURFACES = {"asphalt", "concrete", "clay", "sand", "dirt", "paved", "tartan", "acrylic", "compacted"}


def query(bbox):
    sel = [
        'nwr["leisure"~"^(park|garden|common|playground|recreation_ground|dog_park|pitch|stadium|track|swimming_pool)$"]',
        'nwr["landuse"~"^(grass|meadow|village_green|recreation_ground)$"]',
        'nwr["natural"~"^(grassland|water)$"]',
    ]
    return f"[out:json][timeout:90];({''.join(s + f'({bbox});' for s in sel)});out geom;"


def fetch(q):
    body = urllib.parse.urlencode({"data": q}).encode()
    for attempt, url in enumerate(ENDPOINTS * 3):
        if attempt:
            time.sleep(4)
        try:
            req = urllib.request.Request(url, data=body, headers={"User-Agent": "campus-map/0.1"})
            with urllib.request.urlopen(req, timeout=120) as r:
                data = json.load(r)
                print("OK:", url)
                return data
        except Exception as e:
            print("failed:", url, e)
    raise SystemExit("all endpoints failed")


def classify(t):
    leisure, landuse, natural = t.get("leisure"), t.get("landuse"), t.get("natural")
    if leisure == "swimming_pool":
        return "pool"
    if natural == "water":
        return "water"
    if leisure == "track":
        return "track"
    if leisure == "pitch":
        sports = set((t.get("sport") or "").split(";"))
        if sports & COURT_SPORTS or t.get("surface") in HARD_SURFACES:
            return "court"
        return "field"
    if leisure == "stadium":
        return "stadium"
    if leisure in LAWN or landuse in LAWN or natural in LAWN:
        return "lawn"
    return None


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


def outer_ring(geom):
    if geom["type"] == "Polygon":
        return geom["coordinates"][0]
    if geom["type"] == "MultiPolygon":
        return [c for poly in geom["coordinates"] for c in poly[0]]
    if geom["type"] == "LineString":
        return geom["coordinates"]
    return [c for line in geom["coordinates"] for c in line]


def r6(p):
    return [round(p["lon"], 6), round(p["lat"], 6)]


def join_rings(ways):
    """Stitch relation member ways into closed rings."""
    ways = [w[:] for w in ways if len(w) > 1]
    rings = []
    while ways:
        ring = ways.pop(0)
        changed = True
        while ring[0] != ring[-1] and changed:
            changed = False
            for i, w in enumerate(ways):
                if w[0] == ring[-1]:
                    ring += w[1:]
                elif w[-1] == ring[-1]:
                    ring += w[::-1][1:]
                elif w[-1] == ring[0]:
                    ring = w[:-1] + ring
                elif w[0] == ring[0]:
                    ring = w[::-1][:-1] + ring
                else:
                    continue
                ways.pop(i)
                changed = True
                break
        if ring[0] == ring[-1] and len(ring) >= 4:
            rings.append(ring)
    return rings


def geometry(el, kind):
    if el["type"] == "way":
        pts = [r6(p) for p in el.get("geometry", [])]
        if len(pts) < 2:
            return None
        closed = pts[0] == pts[-1] and len(pts) >= 4
        if kind == "track" and not (closed and el["tags"].get("area") == "yes"):
            return {"type": "LineString", "coordinates": pts}
        return {"type": "Polygon", "coordinates": [pts]} if closed else None
    if el["type"] == "relation":
        outer = join_rings([[r6(p) for p in m.get("geometry", [])] for m in el.get("members", []) if m.get("role") == "outer"])
        inner = join_rings([[r6(p) for p in m.get("geometry", [])] for m in el.get("members", []) if m.get("role") == "inner"])
        if not outer:
            return None
        return {"type": "MultiPolygon", "coordinates": [[o] + inner for o in outer]}
    return None


def area_m2(geom):
    if geom["type"] == "Polygon":
        rings = [geom["coordinates"][0]]
    elif geom["type"] == "MultiPolygon":
        rings = [p[0] for p in geom["coordinates"]]
    else:
        return 0
    total = 0
    for ring in rings:
        lat0 = sum(p[1] for p in ring) / len(ring)
        kx = 111195 * math.cos(math.radians(lat0))
        pts = [(x * kx, y * 111195) for x, y in ring]
        total += abs(sum(pts[i][0] * pts[i - 1][1] - pts[i - 1][0] * pts[i][1] for i in range(len(pts)))) / 2
    return total


def main():
    campus = sys.argv[1] if len(sys.argv) > 1 else "calpoly"
    man = json.load(open(ROOT / "public" / "campuses" / campus / "campus.json"))
    w, s, e, n = man["bounds"]
    data = fetch(query(f"{s},{w},{n},{e}"))
    boundary = load_boundary(campus)
    feats = []
    for el in data["elements"]:
        t = el.get("tags", {})
        kind = classify(t)
        if not kind:
            continue
        geom = geometry(el, kind)
        if not geom or not touches(outer_ring(geom), boundary):
            continue
        props = {"id": f"{el['type'][0]}{el['id']}", "kind": kind, "name": t.get("name", "")}
        if t.get("sport"):
            props["sport"] = t["sport"].replace("_", " ").replace(";", ", ")
        props["area"] = round(area_m2(geom))
        feats.append({"type": "Feature", "properties": props, "geometry": geom})
    # Bigger areas first, so small courts and pools draw on top of the lawns around them.
    feats.sort(key=lambda f: -f["properties"]["area"])
    dest = ROOT / "public" / "campuses" / campus / "grounds.geojson"
    json.dump({"type": "FeatureCollection", "features": feats}, open(dest, "w"), ensure_ascii=False, separators=(",", ":"))
    print(len(feats), "features", dict(Counter(f["properties"]["kind"] for f in feats)))
    print("named:", sorted(f["properties"]["name"] for f in feats if f["properties"]["name"]))
    print("wrote", dest, f"({dest.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
