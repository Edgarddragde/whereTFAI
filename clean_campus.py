#!/usr/bin/env python3
"""Remove non-Cal-Poly buildings using the OSM campus boundary polygon.

Keep a BUILDING feature if either:
  - it has an official Cal Poly building number (props.bldg), OR
  - any part of it lies inside the campus boundary, buffered outward ~6%
    (so buildings right on the property edge, e.g. Administration, are kept).
All non-building features (paths) are always kept.

Boundary: campus_boundary.json (OSM way 290467779, amenity=university).
Usage:
  python3 clean_campus.py            # dry run: report only
  python3 clean_campus.py --apply    # rewrite campus.geojson + campus.enriched.geojson
"""
import json, sys

BOUNDARY = "campus_boundary.json"
FILES = ["campus.geojson", "campus.enriched.geojson"]
BUFFER = 1.06  # scale boundary outward 6% from its centroid (~100m)


def load_boundary():
    poly = json.load(open(BOUNDARY))["coordinates"][0]
    cx = sum(p[0] for p in poly) / len(poly)
    cy = sum(p[1] for p in poly) / len(poly)
    return [[cx + (x - cx) * BUFFER, cy + (y - cy) * BUFFER] for x, y in poly]


def point_in(x, y, poly):
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / (yj - yi) + xi):
            inside = not inside
        j = i
    return inside


def keep_building(f, poly):
    if (f["properties"].get("bldg") or "").strip():
        return True  # official number => definitely Cal Poly
    # centroid or any outline vertex inside the buffered boundary
    ring0 = f["geometry"]["coordinates"][0]
    cx = sum(p[0] for p in ring0) / len(ring0)
    cy = sum(p[1] for p in ring0) / len(ring0)
    if point_in(cx, cy, poly):
        return True
    for ring in f["geometry"]["coordinates"]:
        for x, y in ring:
            if point_in(x, y, poly):
                return True
    return False


def process(path, poly, apply):
    d = json.load(open(path))
    kept, removed = [], []
    for f in d["features"]:
        if f.get("properties", {}).get("kind") != "building":
            kept.append(f)  # paths etc. always kept
            continue
        (kept if keep_building(f, poly) else removed).append(f)

    buildings = [f for f in d["features"] if f.get("properties", {}).get("kind") == "building"]
    numbered_removed = [f for f in removed if (f["properties"].get("bldg") or "").strip()]
    admin_kept = any(f["properties"].get("name") == "Administration"
                     for f in kept if f.get("properties", {}).get("kind") == "building")

    print(f"=== {path} ===")
    print(f"  buildings: {len(buildings)} | kept: {len([f for f in kept if f.get('properties',{}).get('kind')=='building'])} | removed: {len(removed)}")
    print(f"  numbered buildings removed (must be 0): {len(numbered_removed)}")
    print(f"  Administration kept: {admin_kept}")
    print(f"  non-building features kept: {len([f for f in kept if f.get('properties',{}).get('kind')!='building'])}")

    if apply:
        d["features"] = kept
        json.dump(d, open(path, "w"))
        print(f"  APPLIED -> {len(kept)} features written")
    else:
        print("  (dry run — pass --apply to write)")


def main():
    apply = "--apply" in sys.argv
    poly = load_boundary()
    for path in FILES:
        process(path, poly, apply)


if __name__ == "__main__":
    main()
