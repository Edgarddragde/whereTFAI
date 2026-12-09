#!/usr/bin/env python3
"""Build the shippable campus pack from the raw/enriched data.

  data/raw/campus.enriched.geojson  ->  public/campuses/<campus>/map.geojson

Trims coordinate precision (6 dp ~ 0.1 m), drops unused props, cleans display
names, and prints the bounds to paste into campus.json.

Usage: python3 scripts/build_pack.py [campus] [source.geojson]
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
campus = sys.argv[1] if len(sys.argv) > 1 else "calpoly"
src = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "data" / "raw" / "campus.enriched.geojson"
dest = ROOT / "public" / "campuses" / campus / "map.geojson"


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


# Per-campus fixes for numbers the automatic enrichment got wrong: name -> official code.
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
    }
}.get(campus, {})

data = json.load(open(src))
feats, xs, ys = [], [], []
for f in data["features"]:
    p, g = f["properties"], f["geometry"]
    kind = p.get("kind")
    if kind == "building":
        geom = {"type": "Polygon", "coordinates": [[r6(c) for c in ring] for ring in g["coordinates"]]}
        props = {"id": p["id"], "kind": kind, "name": clean_name(p.get("name") or ""),
                 "h": p.get("h", 8), "min_h": p.get("min_h", 0),
                 "bldg": p.get("bldg", ""), "number": p.get("number", "")}
        if props["name"] in OVERRIDES:
            props["number"] = OVERRIDES[props["name"]]
            props["bldg"] = str(int(re.match(r"\d+", props["number"]).group()))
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
print(len(feats), "features ->", dest, f"({dest.stat().st_size // 1024} KB)")
print("bounds [w,s,e,n]:", [round(min(xs), 4), round(min(ys), 4), round(max(xs), 4), round(max(ys), 4)])
