# Campus Map

A mobile-first 3D walking map for a university campus. Built for students, visitors and first-timers on their phones. Cal Poly is the first campus.

What it does:

- 3D buildings you can tap, with search by name or building number
- Walking directions between any places, from your location when you are on campus
- Lawns, sports fields, courts, the running track, water and pools drawn on the map; named ones (Dexter Lawn, Mustang Memorial Field) are searchable
- Parking, bike racks, bus stops and ATMs
- Floors and room numbers for 139 buildings, with a link to the official floor plan
- Room layouts drawn inside 70 buildings, floor by floor
- Events pinned to the room they are in
- Today's campus events placed on the map, one pin per event
- Import a class schedule (.ics) and see the walk between classes, with a warning when the gap is too short
- Works offline after the first visit: map, search, directions and schedule
- Shareable links to a place, light and dark mode, installable to the home screen

## Quick start

Requires Node 20+ and [pnpm](https://pnpm.io) (`npm install -g pnpm`).

```bash
pnpm install
pnpm dev
```

Open the printed URL. To try it on a phone, use the "Network" URL from the same output while on the same Wi-Fi. Location only works over HTTPS or `localhost`, so on a phone over plain HTTP the location button will report an error.

```bash
pnpm build     # production build in dist/
pnpm preview   # serve dist/ locally
```

Offline support is only active in the production build, so use `pnpm preview` to try it. See [Architecture](docs/architecture.md#offline).

## Where things are

| Path | What |
| --- | --- |
| `index.html` | Page shell. Vue mounts the app on `#root` |
| `src/components/` | Vue components: the shell pieces, `views/` (one per sheet screen) and `rows/` |
| `src/store/` | App state and actions |
| `src/lib/` | Plain JS: campus data, map, walking graph, calendar parsing |
| `public/campuses/<id>/` | One folder of data per campus (the "campus pack") |
| `public/sw.js` | Service worker that makes the site work offline |
| `scripts/` | Python scripts that build and refresh campus data |
| `data/raw/` | Source data the scripts work from. Not shipped |
| `.github/workflows/deploy.yml` | Build and deploy to GitHub Pages, refresh events daily |
| `docs/` | Developer docs |

## Docs

- [Architecture](docs/architecture.md): how the app is put together and where to change things
- [Campus data](docs/data.md): the campus pack format, the data scripts, adding a new university
- [Room data status](docs/room-status.md): generated list of which buildings have usable room layouts and which do not, and how each current event is placed
- [Deployment](docs/deployment.md): hosting, the daily events refresh, when a database is worth adding

## Common tasks

| I want to | Go to |
| --- | --- |
| Change how something looks | The component's `<style>` block, or `src/style.css` for shared pieces |
| Change a screen in the bottom sheet | `src/components/views/` |
| Add a button behaviour | A function in `src/store/navigation.js`, called from the component |
| Add a category chip | `src/lib/categories.js` and `scripts/fetch_pois.py` |
| Refresh floor and room data | `python3 scripts/fetch_rooms.py`, then `python3 scripts/align_rooms.py`, then `python3 scripts/room_status.py` |
| Change map colours or layers | `src/lib/mapview.js` (`PALETTE`) |
| Refresh lawns, fields, courts and water | `python3 scripts/fetch_grounds.py` |
| Refresh streets | `python3 scripts/fetch_roads.py` |
| Fix a wrong building name or number | `OVERRIDES` in `scripts/build_pack.py`, then rebuild the pack |
| Make an event location match a building | `aliases` in `public/campuses/calpoly/campus.json` |
| Refresh events | `python3 scripts/fetch_events.py` |

