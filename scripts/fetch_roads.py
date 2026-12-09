#!/usr/bin/env python3
"""Fetch campus streets from OpenStreetMap.

Streets are public roads (tertiary, unclassified, residential) plus named
service and pedestrian roads, for example Grand Avenue, Perimeter Road, Via
Carta. Parts of Perimeter Road are tagged service and parts of Via Carta
pedestrian, so without the named ones the streets have gaps. Unnamed service
roads (parking aisles, driveways) are left out.

The app draws them like walkways and adds them to the walking graph, so a
route can follow a street where there is no separate footway.

Keeps only segments with at least one end inside the campus boundary
(data/raw/campus_boundary.json), so roads through the neighbourhood are cut
off at the campus edge.

Writes public/campuses/<campus>/roads.geojson. Each feature has:
  id, kind (street), highway, name

Usage: python3 scripts/fetch_roads.py [campus]     (default: calpoly)
"""
import json, sys
from collections import Counter
from pathlib import Path
from fetch_pois import fetch, bbox_of
from fetch_grounds import load_boundary, in_ring

ROOT = Path(__file__).resolve().parent.parent
STREETS = "primary|secondary|tertiary|unclassified|residential|living_street"


def query(bbox):
    return (
        "[out:json][timeout:60];("
        f'way["highway"~"^({STREETS})$"]({bbox});'
        f'way["highway"~"^(service|pedestrian)$"]["name"]({bbox});'
        ");out geom tags;"
    )


def pieces(coords, boundary):
    """Split a line into runs of segments that have an end inside the boundary."""
    if boundary is None:
        return [coords]
    runs, cur = [], []
    for a, b in zip(coords, coords[1:]):
        if in_ring(a, boundary) or in_ring(b, boundary):
            if not cur:
                cur = [a]
            cur.append(b)
        elif cur:
            runs.append(cur)
            cur = []
    if cur:
        runs.append(cur)
    return runs


def main():
    campus = sys.argv[1] if len(sys.argv) > 1 else "calpoly"
    boundary = load_boundary(campus)
    data = fetch(query(bbox_of(campus)))
    features = []
    for el in data["elements"]:
        tags = el.get("tags", {})
        coords = [[round(p["lon"], 6), round(p["lat"], 6)] for p in el.get("geometry", [])]
        for i, run in enumerate(pieces(coords, boundary)):
            features.append({
                "type": "Feature",
                "properties": {"id": f"w{el['id']}" + (f"-{i}" if i else ""), "kind": "street", "highway": tags.get("highway", ""), "name": tags.get("name", "")},
                "geometry": {"type": "LineString", "coordinates": run},
            })
    dest = ROOT / "public" / "campuses" / campus / "roads.geojson"
    json.dump({"type": "FeatureCollection", "features": features}, open(dest, "w"), ensure_ascii=False, separators=(",", ":"))
    print(len(features), "lines", dict(Counter(f["properties"]["kind"] for f in features)))
    print("wrote", dest)


if __name__ == "__main__":
    main()
