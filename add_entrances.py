#!/usr/bin/env python3
"""Attach OSM entrance nodes to their buildings and merge them into the campus data.

For each entrance node (entrances_osm.json): find its building by
  1. point-in-polygon (entrance sits on/inside a building outline), else
  2. nearest building centroid within 40 m.
Entrances that match nothing within 40 m are dropped (they belong to buildings we
removed in cleanup, or are standalone gates).

Emits one Point feature per matched entrance:
  properties: kind='entrance', etype (main|yes|...), bldg_id, bldg_name
Merged into campus.geojson and campus.enriched.geojson. Idempotent: existing
kind=='entrance' features are removed first, then re-added. Buildings/paths untouched.

Usage:
  python3 add_entrances.py            # dry run report
  python3 add_entrances.py --apply    # write files
"""
import json, math, sys

ENT = "entrances_osm.json"
FILES = ["campus.geojson", "campus.enriched.geojson"]
NEAR_M = 40.0


def haversine(a, b):
    R = 6371000; r = math.pi / 180
    p1, p2 = a[1] * r, b[1] * r
    dp = (b[1] - a[1]) * r; dl = (b[0] - a[0]) * r
    x = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(x))


def point_in(x, y, ring):
    inside = False; n = len(ring); j = n - 1
    for i in range(n):
        xi, yi = ring[i]; xj, yj = ring[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / (yj - yi) + xi):
            inside = not inside
        j = i
    return inside


def centroid(f):
    ring = f["geometry"]["coordinates"][0]
    return [sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)]


def match_entrance(x, y, buildings):
    for b in buildings:
        if point_in(x, y, b["geometry"]["coordinates"][0]):
            return b
    best, bd = None, 1e18
    for b in buildings:
        dd = haversine([x, y], centroid(b))
        if dd < bd:
            bd, best = dd, b
    return best if bd <= NEAR_M else None


def build_entrance_features(buildings):
    ents = json.load(open(ENT))["elements"]
    feats, matched, unmatched = [], 0, 0
    covered = set()
    for e in ents:
        x, y = e["lon"], e["lat"]
        b = match_entrance(x, y, buildings)
        if not b:
            unmatched += 1
            continue
        matched += 1
        bp = b["properties"]
        covered.add(bp.get("id"))
        feats.append({
            "type": "Feature",
            "properties": {
                "kind": "entrance",
                "etype": (e.get("tags", {}) or {}).get("entrance", "yes"),
                "bldg_id": bp.get("id"),
                "bldg_name": bp.get("name", ""),
            },
            "geometry": {"type": "Point", "coordinates": [x, y]},
        })
    return feats, matched, unmatched, covered


def process(path, apply):
    d = json.load(open(path))
    buildings = [f for f in d["features"] if f.get("properties", {}).get("kind") == "building"]
    feats, matched, unmatched, covered = build_entrance_features(buildings)
    mains = sum(1 for f in feats if f["properties"]["etype"] == "main")

    print(f"=== {path} ===")
    print(f"  buildings: {len(buildings)}")
    print(f"  entrances matched: {matched} | dropped (>40m): {unmatched} | main doors: {mains}")
    print(f"  distinct buildings covered: {len(covered)}")

    if apply:
        kept = [f for f in d["features"] if f.get("properties", {}).get("kind") != "entrance"]
        d["features"] = kept + feats
        json.dump(d, open(path, "w"))
        print(f"  APPLIED -> {len(d['features'])} features ({len(feats)} entrances)")
    else:
        print("  (dry run — pass --apply to write)")


def main():
    apply = "--apply" in sys.argv
    for path in FILES:
        process(path, apply)


if __name__ == "__main__":
    main()
