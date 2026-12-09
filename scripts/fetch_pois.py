#!/usr/bin/env python3
"""Fetch campus points of interest (parking, bike racks, bus stops, ATMs) from OSM.

Keeps only points inside the campus boundary (data/raw/campus_boundary.json), so
apartment lots and bike racks in the neighbourhood around campus are left out.

Writes public/campuses/<campus>/pois.json as a compact list:
  [{id, cat, name, lon, lat, tags:{...}}]

Usage: python3 scripts/fetch_pois.py [campus]     (default: calpoly)
"""
import json, sys, urllib.parse, urllib.request
from pathlib import Path
from fetch_grounds import load_boundary, in_ring

ROOT = Path(__file__).resolve().parent.parent
ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
]

# category -> list of (key, regex) OSM selectors
CATEGORIES = {
    "parking":  [("amenity", "parking")],
    "bike":     [("amenity", "bicycle_parking|bicycle_repair_station")],
    "atm":      [("amenity", "atm|bank")],
    "transit":  [("highway", "bus_stop")],
}
KEEP_TAGS = ("wheelchair", "access", "fee", "capacity", "level", "description", "brand", "operator")


def bbox_of(campus):
    man = json.load(open(ROOT / "public" / "campuses" / campus / "campus.json"))
    w, s, e, n = man["bounds"]
    return f"{s},{w},{n},{e}"


def query(bbox):
    parts = []
    for sels in CATEGORIES.values():
        for k, rx in sels:
            parts.append(f'nwr["{k}"~"^({rx})$"]({bbox});')
    return f"[out:json][timeout:60];({''.join(parts)});out center tags;"


def fetch(q):
    body = urllib.parse.urlencode({"data": q}).encode()
    import time
    for attempt, url in enumerate(ENDPOINTS * 3):
        if attempt:
            time.sleep(4)
        try:
            req = urllib.request.Request(url, data=body, headers={"User-Agent": "campus-map/0.1"})
            with urllib.request.urlopen(req, timeout=90) as r:
                print("OK:", url)
                return json.load(r)
        except Exception as e:
            print("failed:", url, e)
    raise SystemExit("all endpoints failed")


def categorize(tags):
    import re
    for cat, sels in CATEGORIES.items():
        for k, rx in sels:
            if k in tags and re.fullmatch(rx, tags[k]):
                return cat
    return None


def main():
    campus = sys.argv[1] if len(sys.argv) > 1 else "calpoly"
    data = fetch(query(bbox_of(campus)))
    boundary = load_boundary(campus)
    out, seen = [], set()
    for el in data["elements"]:
        tags = el.get("tags", {})
        cat = categorize(tags)
        if not cat:
            continue
        if tags.get("access") == "private" and cat != "parking":
            continue
        lon = el.get("lon") or el.get("center", {}).get("lon")
        lat = el.get("lat") or el.get("center", {}).get("lat")
        if lon is None:
            continue
        if boundary and not in_ring([lon, lat], boundary):
            continue
        key = (cat, round(lon, 4), round(lat, 4), tags.get("name", ""))
        if key in seen:
            continue
        seen.add(key)
        out.append({
            "id": f"{el['type'][0]}{el['id']}", "cat": cat, "name": tags.get("name", ""),
            "lon": round(lon, 6), "lat": round(lat, 6),
            "tags": {k: tags[k] for k in KEEP_TAGS if k in tags},
        })
    dest = ROOT / "public" / "campuses" / campus / "pois.json"
    json.dump(out, open(dest, "w"), ensure_ascii=False, separators=(",", ":"))
    from collections import Counter
    print(len(out), "POIs", dict(Counter(p["cat"] for p in out)))
    print("wrote", dest)


if __name__ == "__main__":
    main()
