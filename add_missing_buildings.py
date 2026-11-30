#!/usr/bin/env python3
"""Extract the two buildings missing from campus data (Robert E. Kennedy Library
and the main Engineering building) from new_calpoly_buildings.geojson and append
them to both campus.geojson and campus.enriched.geojson in the building schema.

Schema produced (matches existing buildings):
  top-level: type, properties, geometry(Polygon), id(int)
  properties: id, name, kind='building', h, h_src, min_h, number, bldg

Idempotent: removes any existing feature with the same id before appending.
"""
import json, re

SRC = "new_calpoly_buildings.geojson"
TARGETS = {
    "relation/2806804": "Robert E. Kennedy Library",
    "relation/4504112": "Engineering",
}
# Official building numbers (from name_buildings.pdf): library=035-0, engineering=013-0.
NUMBERS = {
    "Robert E. Kennedy Library": "035-0",
    "Engineering": "013-0",
}


def parse_levels_height(tags):
    for key in ("height",):
        if key in tags:
            m = re.match(r"\s*([\d.]+)", str(tags[key]))
            if m:
                return float(m.group(1)), "height"
    for key in ("building:levels", "levels"):
        if key in tags:
            m = re.match(r"\s*([\d.]+)", str(tags[key]))
            if m:
                return float(m.group(1)) * 3.5, "levels"
    return 8.0, "default"


def stable_id(osm_id):
    # "relation/2806804" -> a stable positive int id that won't collide with way ids.
    n = int(re.search(r"(\d+)", osm_id).group(1))
    return 900000000 + n  # offset keeps relation ids clear of existing way ids


def build_feature(src_feat):
    p = src_feat["properties"]
    name = p["name"]
    h, h_src = parse_levels_height(p)
    number = NUMBERS.get(name, "")
    bldg = str(int(number.split("-")[0])) if number else ""
    fid = stable_id(p["@id"])
    geom = src_feat["geometry"]
    if geom["type"] == "MultiPolygon":
        # flatten to the largest polygon's rings (our renderer/routing expect Polygon)
        geom = {"type": "Polygon", "coordinates": max(geom["coordinates"], key=lambda poly: len(poly[0]))}
    return {
        "type": "Feature",
        "id": fid,
        "properties": {
            "id": fid, "name": name, "kind": "building",
            "h": h, "h_src": h_src, "min_h": 0.0,
            "number": number, "bldg": bldg,
        },
        "geometry": geom,
    }


def extract():
    src = json.load(open(SRC))
    found = {}
    for f in src["features"]:
        aid = f.get("properties", {}).get("@id")
        if aid in TARGETS and f.get("geometry"):
            found[aid] = build_feature(f)
    missing = set(TARGETS) - set(found)
    if missing:
        raise SystemExit(f"could not find targets: {missing}")
    return list(found.values())


def append_to(path, new_feats):
    d = json.load(open(path))
    new_ids = {f["id"] for f in new_feats}
    # drop any prior copies (idempotent), then append
    d["features"] = [f for f in d["features"] if f.get("id") not in new_ids
                     and f.get("properties", {}).get("id") not in new_ids]
    d["features"].extend(new_feats)
    json.dump(d, open(path, "w"))
    return len(d["features"])


def main():
    feats = extract()
    for f in feats:
        p = f["properties"]
        print(f"extracted {p['name']!r}  id={f['id']}  h={p['h']} ({p['h_src']})  "
              f"bldg={p['bldg']}  ring_pts={len(f['geometry']['coordinates'][0])}")
    for path in ("campus.enriched.geojson", "campus.geojson"):
        total = append_to(path, feats)
        print(f"{path}: now {total} features")


if __name__ == "__main__":
    main()
