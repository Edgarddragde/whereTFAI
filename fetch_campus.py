import json, re, urllib.request, urllib.parse
from collections import Counter

ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]
# south, west, north, east: rough core of campus; adjust after you look at the result
BBOX = "35.2960,-120.6760,35.3130,-120.6490"

QUERY = f"""[out:json][timeout:60];
(
  way["building"]({BBOX});
  way["highway"~"footway|path|steps|pedestrian|cycleway|service"]({BBOX});
);
out geom;"""

def fetch():
    body = urllib.parse.urlencode({"data": QUERY}).encode()
    for url in ENDPOINTS:
        try:
            req = urllib.request.Request(url, data=body,
                  headers={"User-Agent": "campus-map-experiment/0.1"})
            with urllib.request.urlopen(req, timeout=90) as r:
                print("OK:", url)
                return json.load(r)
        except Exception as e:
            print("failed:", url, e)
    raise SystemExit("all endpoints failed")

def parse_height(tags):
    """Return (meters, source). Tracks where each height came from."""
    if "height" in tags:
        m = re.match(r"\s*([\d.]+)", tags["height"])
        if m: return float(m.group(1)), "height"
    if "building:levels" in tags:
        m = re.match(r"\s*([\d.]+)", tags["building:levels"])
        if m: return float(m.group(1)) * 3.5, "levels"
    return 8.0, "default"

def to_feature(el, stats):
    coords = [[p["lon"], p["lat"]] for p in el.get("geometry", [])]
    if len(coords) < 2: return None
    tags = el.get("tags", {})
    props = {"id": el["id"], "name": tags.get("name", "")}
    if "building" in tags:
        if coords[0] != coords[-1] or len(coords) < 4: return None
        h, src = parse_height(tags)
        props.update(kind="building", h=h, h_src=src,
                     min_h=float(tags.get("min_height", 0) or 0))
        stats[src] += 1
        geom = {"type": "Polygon", "coordinates": [coords]}
    else:
        props.update(kind="path", highway=tags.get("highway", ""))
        geom = {"type": "LineString", "coordinates": coords}
    return {"type": "Feature", "properties": props, "geometry": geom}

data = fetch()
stats = Counter()
feats = [f for el in data["elements"] if (f := to_feature(el, stats))]
json.dump({"type": "FeatureCollection", "features": feats},
          open("campus.geojson", "w"))
print(len(feats), "features | building height sources:", dict(stats))
