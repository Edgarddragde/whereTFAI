# Campus data

Each university is a folder under `public/campuses/<id>/`. The app loads whichever one `?campus=<id>` names. Nothing in `src/` is specific to Cal Poly.

## The campus pack

| File | Required | Content |
| --- | --- | --- |
| `campus.json` | yes | Manifest: name, camera, bounds, file names, aliases |
| `map.geojson` | yes | Buildings, walking paths, entrances |
| `pois.json` | no | Food, restrooms, parking and other points |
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
[{ "id": "n123", "cat": "food", "name": "Subway", "lon": -120.66, "lat": 35.30, "tags": { "opening_hours": "..." } }]
```

`cat` must be a key in `src/categories.js`.

### events.json

```json
{ "date": "2026-12-08", "events": [{ "title": "...", "start": "13:00", "online": false, "building_name": "...", "bldg": "180", "room": "0113", "link": "https://..." }] }
```

Events are matched to a building by name first, then by `bldg`. Unmatched events still show in the list and open their link.

## Scripts

Python 3, standard library only, except `enrich_buildings.py` which needs `pypdf`.

Run these from the repository root:

| Script | Does |
| --- | --- |
| `scripts/build_pack.py [campus] [source.geojson]` | Builds `map.geojson` from `data/raw/campus.enriched.geojson`: trims precision, cleans names, applies `OVERRIDES`, prints the bounds |
| `scripts/fetch_pois.py [campus]` | Downloads points of interest inside the manifest bounds from OpenStreetMap and writes `pois.json` |
| `scripts/fetch_events.py` | Downloads today's Cal Poly events and writes `events.json`. Leaves the file alone if the download fails |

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

## Fixing data

- **Wrong building number or missing number**: add the cleaned name and official code to `OVERRIDES` in `scripts/build_pack.py`, then run it
- **Event or class not matching a building**: add an entry to `aliases` in `campus.json`
- **Missing restroom, entrance or path**: the source is OpenStreetMap. Add it there, then re-run the fetch scripts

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
- OpenStreetMap lists only 6 restrooms. Indoor ones are mostly unmapped
- Water fountains were removed as a category because OpenStreetMap had only 3. To bring it back, add `water` to `CATEGORIES` in both `scripts/fetch_pois.py` and `src/categories.js`
- `data/raw/new_calpoly_buildings.geojson` is not used by anything and its coordinates are not at Cal Poly
