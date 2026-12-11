# Campus data

Each university is a folder under `public/campuses/<id>/`. The app loads whichever one `?campus=<id>` names. Nothing in `src/` is specific to Cal Poly.

## The campus pack

| File | Required | Content |
| --- | --- | --- |
| `campus.json` | yes | Manifest: name, camera, bounds, file names, aliases |
| `map.geojson` | yes | Buildings, walking paths, entrances |
| `pois.json` | no | Parking, bike racks, bus stops, ATMs |
| `rooms.json` | no | Floors and rooms per building |
| `grounds.geojson` | no | Lawns, fields, courts, track, water, pools |
| `roads.geojson` | no | Campus streets, drawn like walkways and used for walking routes |
| `indoor/<code>.json` | no | Wall lines for each floor of one building |
| `events.json` | no | The day's events |
| `sample_schedule.ics` | no | Demo schedule for the "Try a sample" button |

`public/campuses/index.json` lists the available campuses.

### campus.json

```json
{
  "id": "calpoly",
  "name": "Cal Poly",
  "center": [-120.6596, 35.3015],
  "zoom": 15.6,
  "bearing": -20,
  "bounds": [-120.6759, 35.2957, -120.6489, 35.3122],
  "accent": "#1f6f4a",
  "files": { "map": "map.geojson", "pois": "pois.json", "events": "events.json", "sampleSchedule": "sample_schedule.ics" },
  "featured": ["65", "35", "180"],
  "aliases": { "chumash auditorium": "65" }
}
```

- `bounds` is `[west, south, east, north]`. It limits panning and decides whether the user counts as on campus
- `accent` is the brand colour used for buttons and the selected building
- `featured` is a list of building numbers shown as "Popular spots"
- `terrain` (optional) stretches the campus's own height band when terrain is on: `{ "base": 85, "top": 145, "factor": 2.5 }` means ground between 85 m and 145 m above sea level is shown 2.5 times as steep. Pick `base` near the lowest point of campus and `top` near the highest building ground
- `indoor` is the folder holding the per-building wall files. Leave it out for a campus without them
- `aliases` maps a lowercase name to a building number. Use it when an event or schedule location does not match a building name, for example a room inside a building

### map.geojson

One FeatureCollection. `properties.kind` says what each feature is.

| kind | Geometry | Properties |
| --- | --- | --- |
| `building` | Polygon | `id`, `name`, `h` (height, metres), `min_h`, `bldg` (`"52"`), `number` (`"052-0"`) |
| `path` | LineString | `id`, `highway` (`footway`, `steps`, `service`, ...) |
| `entrance` | Point | `etype` (`main` or other), `bldg_id` (the building's `id`) |

Buildings without a name are drawn but cannot be selected or searched.

### pois.json

```json
[{ "id": "n123", "cat": "atm", "name": "Chase", "lon": -120.66, "lat": 35.30, "tags": { "operator": "Chase" } }]
```

`cat` must be a key in `src/lib/categories.js`. The categories are `parking`, `bike`, `transit` and `atm`. Food, coffee, restrooms, water, libraries and sights were removed on purpose; to add a category, add it to `CATEGORIES` in both `scripts/fetch_pois.py` and `src/lib/categories.js` and re-run the script.

### roads.geojson

LineString features, properties `id`, `kind` (`street`), `highway` and `name`. Drawn in the same style as walkways and added to the walking graph.

Streets are OSM `highway` primary, secondary, tertiary, unclassified, residential and living_street, plus service and pedestrian roads that have a name. Parts of Perimeter Road are tagged service and parts of Via Carta pedestrian, so the named ones are needed to keep them in one piece. Unnamed service roads (parking aisles, driveways) are left out. Segments with neither end inside the campus boundary are dropped.

### grounds.geojson

Polygons (and, rarely, lines for a track drawn as a line), largest first so small courts draw over the lawns around them.

| Property | Meaning |
| --- | --- |
| `id` | OpenStreetMap id with a type letter (`w123`, `r456`) |
| `kind` | `lawn`, `field`, `stadium`, `court`, `track`, `water` or `pool` |
| `name` | Name if mapped, else empty. Named ones become searchable, tappable places |
| `sport` | For fields and courts, from OpenStreetMap (`tennis`, `american football, soccer`) |
| `area` | Square metres |

How OpenStreetMap tags map to kinds (`classify` in `scripts/fetch_grounds.py`):

| Kind | Tags | Colour |
| --- | --- | --- |
| `lawn` | parks, gardens, commons, playgrounds, grass, meadow, grassland | green |
| `field` | `leisure=pitch` with a grass sport or no sport | darker green |
| `stadium` | `leisure=stadium` (the whole stadium, stands included) | light neutral, so the pitch inside stands out |
| `court` | `leisure=pitch` for basketball, tennis, volleyball, handball, rodeo and similar, or a hard surface | beige |
| `track` | `leisure=track` | brown |
| `water` | `natural=water` | blue |
| `pool` | `leisure=swimming_pool` | brighter blue |

Farmland, orchards, woods and scrub are left out on purpose. Colours are in `PALETTE` in `src/lib/mapview.js`, one set for light mode and one for dark.

### rooms.json

Keyed by the official building code (`"035-0"`), the same value as `number` on map buildings.

```json
{
  "source": "https://afd.calpoly.edu/facilities/campus-maps/building-floor-plans/",
  "generated": "2026-12-08",
  "buildings": {
    "035-0": {
      "name": "Kennedy Library",
      "type": "Building",
      "floors": 5,
      "gsf": 208433,
      "year": 1980,
      "plan": "https://afd.calpoly.edu/.../Building 035-0_Robert E. Kennedy Library.pdf",
      "levels": [
        {
          "label": "Floor 1",
          "level": "1",
          "page": 1,
          "rooms": [
            { "n": "101", "sf": 583, "x": 0.31, "y": 0.42 },
            { "n": "S101", "sf": 190, "x": 0.52, "y": 0.61, "kind": "stairs" }
          ]
        }
      ]
    }
  }
}
```

Building fields:

| Field | Meaning | Present for |
| --- | --- | --- |
| `name`, `type` | Official short name; `Building`, `Complex` and so on | Facilities in the university spreadsheet |
| `floors` | Number of floors | 401 of 403 facilities |
| `gsf` | Gross square feet | Most |
| `year` | Year first occupied | Most |
| `plan` | URL of the official floor plan PDF | 139 buildings |
| `levels` | One entry per page of the floor plan | 139 buildings |

Levels that have been placed on the map also carry:

| Field | Meaning |
| --- | --- |
| `t` | Six numbers that turn a position on the plan page into map coordinates: `lon = t[0]*x + t[1]*y + t[2]`, `lat = t[3]*x + t[4]*y + t[5]`, where `x`, `y` are the page fractions stored on rooms |
| `fit` | How the level was placed: `outline` (plan outline matched to the building footprint) or `stairs` (stacked on another floor using shared stairs and elevators) |
| `walls` | Number of wall segments kept for this floor. The app only offers "Show rooms" when this is at least 30 (`MIN_WALLS` in `src/store/state.js` and `scripts/room_status.py`) |
| `unsure` | `true` when the building outline is symmetric, so the plan fits equally well turned around. The app shows a warning on these floors |

A building that was tried also has `placement`: `{ "overlap": 0.91, "turn": 13.5, "ok": true }`. `overlap` is how much of the plan outline and the footprint coincide (0 to 1), `turn` the rotation in degrees, `ok` whether it passed the 0.55 threshold. `"scale": "estimated"` is added when the plan prints no scale and the size was taken from the footprint.

Level fields: `label` is the page title from the plan (`Floor 2`, `Basement`, `Book Store Mezzanine`). `level` is the floor read from the room numbers (`"2"`, `"B1"`, `"M1"`) or `null` when the rooms do not follow the numbering standard. `page` is the PDF page. `scanned: true` marks a page that is an image with no readable text, so `rooms` is empty.

Room fields:

| Field | Meaning |
| --- | --- |
| `n` | Room number as printed on the plan, without leading zeros (`216`, `120B`, `E46`) |
| `sf` | Area in square feet. Taken from the nearest area label on the page, so treat it as approximate |
| `x`, `y` | Where the room number sits on the plan page, as a fraction of page width and height from the top left. Not map coordinates |
| `kind` | `stairs`, `elevator` or `corridor` for circulation spaces (room numbers starting `S`, `E`, `C`). Absent for ordinary rooms |

How room numbers encode the floor (Cal Poly numbering standard): a room code is four characters plus a suffix, such as `0226-00`. The first two characters are the floor: `02` is floor 2, `B1` is basement 1, `M1` is the mezzanine above floor 1. Printed without leading zeros that is `226`, `B101`, `M101`. Older buildings use wing letters instead (`E46` in Science) and their floor cannot be read from the number.

### indoor/<code>.json

One file per placed building, named by building code. Loaded only when someone opens a floor.

```json
{ "levels": { "1": [3120, 4410, 3120, 5230, ...], "2": [...] } }
```

Keys are plan page numbers, matching `page` in `rooms.json`. Each value is a flat list of wall segments, four integers per segment: `x0, y0, x1, y1` as page fractions times 10000. Apply the level's `t` to get map coordinates.

How the app uses it (`src/lib/campus.js`):

- `campus.facility(place)` returns the entry for a building. A building in a group with no main building on the map (the Sierra Madre and Yosemite towers) uses the group's plan
- `campus.floorOf(place, room)` returns the floor label for a room number, from the plan if the room is listed, else from the numbering rule
- `campus.roomPoint(place, room)` returns the map coordinate, plan page and floor label of a room, or `null` if its floor is not placed
- `campus.indoor(place)` fetches the building's wall file and returns each placed floor as map-coordinate lines and room points
- The file loads in the background after the map is up, so it does not slow the first paint

### events.json

```json
{ "date": "2026-12-08", "events": [{ "title": "...", "start": "13:00", "end": "14:30", "online": false, "building_name": "...", "bldg": "180", "room": "0113", "link": "https://..." }] }
```

`end` is the local end time; an event that runs past midnight ends at `23:59`. Without `end`, the app assumes one hour.

Events are placed by `eventPlace` in `src/lib/campus.js`. The building number (`bldg`, or a `Bldg 27` / `Building 172-H` written in the location text) wins over the name, because names in the feed often differ from the map (`Bonderson Engineering Project Center` is `Bonderson Projects Center`, and a name match would pick the building called `Engineering`). The name match is only kept when it lands on the same building number, so it can pick a wing such as `021-A`. A number with a letter only matches that exact wing; `172-H` is not on the map, so those events stay in the list only. Name matching prefers a place whose name contains the event's text (main building first, then the shortest name) before a place whose whole name appears in the event's text. A location that contains the name of a named lawn, field or other ground is placed on that ground, so club booths listed as `Walter F. Dexter Lawn Booth/Table/Board 01` land on Dexter Lawn (`findByName` in `src/lib/campus.js`). Unmatched events still show in the list and open their link.

## Scripts

Python 3, standard library only, except `enrich_buildings.py` which needs `pypdf`.

Homebrew's Python refuses `pip install` outside a virtual environment, so install the extra packages into `.venv` (git-ignored) once:

```bash
python3 -m venv .venv
.venv/bin/pip install pymupdf numpy scipy xlrd pypdf
```

Then run the scripts that need them with `.venv/bin/python`, for example `.venv/bin/python scripts/align_rooms.py --debug /tmp/plans`. A `ModuleNotFoundError: No module named 'pymupdf'` means the script was run with the system `python3`. `align_rooms.py` rewrites `rooms.json` and `indoor/` for the buildings it runs on, even with `--debug`; pass building codes (`001-0`) to limit it.

Run these from the repository root:

| Script | Does |
| --- | --- |
| `scripts/build_pack.py [campus] [source.geojson]` | Builds `map.geojson` from `data/raw/campus.enriched.geojson`: trims precision, cleans names, applies `OVERRIDES`, drops off-campus buildings, prints the bounds |
| `scripts/fetch_pois.py [campus]` | Downloads points of interest inside the manifest bounds from OpenStreetMap, keeps only those inside the campus boundary (`data/raw/campus_boundary.json`), and writes `pois.json`. Without the boundary, apartment lots and bike racks in the streets around campus get in |
| `scripts/fetch_events.py` | Downloads today's Cal Poly events and writes `events.json`. Leaves the file alone if the download fails |
| `scripts/align_rooms.py` | Places the floor plans on the map: adds `t`, `fit`, `unsure` to `rooms.json` and writes `indoor/*.json`. Run after `fetch_rooms.py` (which resets placements). Needs `pip install pymupdf numpy scipy`. Takes a few minutes. Pass building codes to redo only some; `--debug DIR` writes an overlay image per floor for checking |
| `scripts/fetch_roads.py [campus]` | Downloads streets (public roads plus named service and pedestrian roads) from OpenStreetMap, cuts them at the campus boundary, and writes `roads.geojson` |
| `scripts/fetch_grounds.py [campus]` | Downloads lawns, fields, courts, the track, water and pools inside the manifest bounds from OpenStreetMap, keeps those that reach inside the campus boundary, and writes `grounds.geojson` |
| `scripts/room_status.py` | Writes `docs/room-status.md`: every building's room data status and how each event in the current events file is placed. Run after `align_rooms.py` |
| `scripts/fetch_rooms.py` | Downloads the official floor plan PDFs and facility spreadsheet, reads floors and rooms out of them, writes `rooms.json`. Needs `pip install pymupdf xlrd`. Downloads are cached in `data/raw/floorplans/` (about 60 MB, git-ignored). `--offline` re-runs from the cache |

Run these from `data/raw/` (they read and write files in the current folder):

| Script | Does |
| --- | --- |
| `../../scripts/fetch_campus.py` | Downloads buildings and paths from OpenStreetMap into `campus.geojson` |
| `../../scripts/clean_campus.py` | Drops features outside `campus_boundary.json` |
| `../../scripts/enrich_buildings.py` | Adds building numbers from `name_buildings.pdf`, writes `campus.enriched.geojson` |
| `../../scripts/add_entrances.py --apply` | Attaches entrances from `entrances_osm.json` to buildings |

Full rebuild of the Cal Poly map data:

```bash
cd data/raw
python3 ../../scripts/fetch_campus.py
python3 ../../scripts/clean_campus.py
python3 ../../scripts/enrich_buildings.py
python3 ../../scripts/add_entrances.py --apply
cd ../..
python3 scripts/build_pack.py
python3 scripts/fetch_pois.py
```

The OpenStreetMap servers are sometimes down. `fetch_pois.py` retries across several mirrors; if all fail, run it again later.

## How floor plans are placed on the map

`scripts/align_rooms.py` does this without manual coordinates:

1. The plan PDFs keep their CAD layers. The script takes the wall, door and window layers of a page and fills them in to get the building's outline as drawn
2. The plan's scale is printed in its title block (`1"=35'`), so the outline's real size is known. A few plans print none; for those the size is estimated from the footprint's area
3. It tries every rotation and slides the outline over the building's footprint from the map, keeping the rotation and position with the most overlap
4. Other floors of the same building reuse that rotation. Where two floors share stairs or elevators (`S101` and `S201`), the floor is stacked using those, as long as the result lands at least 80% inside the footprint; otherwise its own outline is matched
5. A building is only placed if the overlap is at least 55%

Check the result with `--debug DIR`: each image shows the plan in red over the footprint in blue.

What can go wrong and what to do:

- **No confident placement**: usually the map footprint is wrong for that building code (two unrelated buildings sharing a number, or a missing one). Fix the number in `OVERRIDES` in `scripts/build_pack.py`, rebuild the pack, run the script for that code
- **Turned around**: rectangular and square buildings fit both ways. The script picks the turn most plans use and sets `unsure`. There is no manual override yet; adding one would mean a small table of code to rotation in the script
- **Rooms outside the building**: some pages hold several drawings (a floor and its mezzanine side by side). Only the drawing that matched is kept; the app drops room labels that fall outside the walls

## Campus boundary

`data/raw/campus_boundary.json` is the university's outline from OpenStreetMap (way 290467779, `amenity=university`). It keeps neighbouring houses, apartments and city parks (Throop Park) off the map:

- `build_pack.py` drops a building with no corner inside the boundary, unless it has a building number and sits within 150 m of the boundary (edge-of-campus facilities). It also drops paths that lie entirely outside, and anything listed by OSM id in `EXCLUDE` (mislabelled or stray shapes the rule misses, such as a second "Administration" 300 m off campus)
- `fetch_grounds.py` drops a lawn, field, court or pool when no part of it is inside the boundary

For another campus, save its outline as `data/raw/<campus>_boundary.json` (a GeoJSON Polygon). Without one, nothing is filtered.

## Fixing data

- **Wrong building number or missing number**: add the cleaned name and official code to `OVERRIDES` in `scripts/build_pack.py`, then run it. Use `""` to clear a wrong number. A wrong number also breaks floor plan placement for the real building, so re-run `align_rooms.py` for that code afterwards
- **A stray shape off campus**: add its OSM id to `EXCLUDE` in `scripts/build_pack.py`
- **Event or class not matching a building**: add an entry to `aliases` in `campus.json`
- **Missing entrance, path or bike rack**: the source is OpenStreetMap. Add it there, then re-run the fetch scripts
- **Building shows no floors**: it has no `number`, or the wrong one. Add it to `OVERRIDES` in `scripts/build_pack.py`. The official codes are in the first column of `rooms.json`

## Adding a university

1. Create `public/campuses/<id>/campus.json`. Start with a rough `bounds` and `center`
2. Change `BBOX` in `scripts/fetch_campus.py` to the campus area and run it in a new raw-data folder
3. Run `python3 scripts/build_pack.py <id> <path to that geojson>` and copy the printed bounds into `campus.json`
4. Run `python3 scripts/fetch_pois.py <id>`
5. Add the campus to `public/campuses/index.json`
6. Open `/?campus=<id>`

Building numbers and events are optional. Without them search works by name only and the Events tab is empty. An events script for a new campus only has to write the `events.json` shape above.

## Known gaps in the Cal Poly data

- Only about half of the 444 buildings have names. The rest are drawn but not selectable
- `data/raw/new_calpoly_buildings.geojson` is not used by anything and its coordinates are not at Cal Poly
- Room data covers the 139 buildings with a published floor plan. 22 of the 402 plan pages are scans with no readable text, so those floors have no room list
- Rooms have a number, an approximate area and a position. They have no name, use or department
- Which buildings are placed, partly placed, possibly turned around, unplaced or unreadable is tracked in [room-status.md](room-status.md). That file is generated; do not edit it
- Rooms are drawn as wall lines and number labels, not as tappable shapes. The plans do not contain room outlines as closed shapes
- The university also publishes one AutoCAD file per floor for 315 buildings. The script only uses that list for floor counts. Reading the drawings themselves would give room outlines
- Some map buildings carry a wrong building number from the automatic name matching (for example `Cal Poly University Store`, `Dairy Products Technology Center`, `Hay Storage Barn`). They show another building's floors until corrected in `OVERRIDES`
- Named map buildings with no number yet: `1901 Marketplace`, `Cal Poly Campus Market`, `Harriet and Charles Luckman Hall`, `Bert and Candace Forbes Center for Excellence`, `Reinhold Aerospace` and a few farm structures
