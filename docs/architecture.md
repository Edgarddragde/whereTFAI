# Architecture

The site is fully static: HTML, CSS, JS and a few JSON files. There is no server and no database. Everything, including routing, runs in the browser.

Source files carry no comments by convention. This document is the explanation.

## Stack

- **Vite** for dev server and build
- **MapLibre GL JS 5** for the map (pinned to v5; v6 changed its packaging)
- **OpenFreeMap** for basemap tiles and fonts (free, no API key)
- No UI framework. The UI is template strings rendered into the bottom sheet

## Modules

| File | Responsibility |
| --- | --- |
| `src/main.js` | App state, the sheet views, user actions, geolocation, schedule storage |
| `src/campus.js` | Loads a campus pack and builds the indexes: places, search, event and schedule matching, route targets |
| `src/mapview.js` | The MapLibre map: style, 3D buildings, labels, markers, route line, camera |
| `src/graph.js` | Walking graph built from path lines, shortest path (Dijkstra with a binary heap) |
| `src/sheet.js` | The draggable bottom sheet with three positions: peek, half, full |
| `src/ics.js` | Reads `.ics` calendar files into a list of class meetings |
| `src/categories.js` | Category list: label, icon, colour |
| `src/geo.js` | Distance, centroid, point-in-polygon, formatting, HTML escaping |
| `src/style.css` | All styling. Colours are CSS variables, dark mode follows the system |

## Screen layout

```
search bar + category chips     #top
map (full screen)               #map
floating buttons (2D/3D, me)    #fabs
bottom sheet                    #sheet
tab bar                         #tabs
```

On screens wider than 760px the same phone UI docks to the left over a full-width map.

## State and rendering

`main.js` holds one state object `S`:

- `tab`: `explore`, `events` or `schedule`
- `view`: what the sheet shows. A tab, or an overlay: `search`, `category`, `place`, `route`
- `place`, `cat`, `query`: the selected place, active category, search text
- `pick`: true while search is being used to choose a route stop
- `me`, `onCampus`: the user's position and whether it is inside the campus bounds
- `stops`, `legs`: the current route. `legs[i]` is the walk from stop `i-1` to stop `i`
- `classes`, `day`: the imported schedule and selected weekday

`VIEWS[S.view]()` returns `{ title, sub, html, close }`. `render()` writes that into the sheet. `go(view, snap)` switches view and moves the sheet.

Buttons in the sheet carry `data-act="name"`. One click listener on the sheet looks the name up in `ACTIONS`. To add a behaviour, add the attribute in a view and a function in `ACTIONS`.

All text that comes from data goes through `esc()` before it is put into HTML.

## Places

`campus.js` turns the data into **places**, the one shape the UI works with:

- Buildings: `{ id: 'b<osm id>', kind: 'building', name, bldg, number, center, ring, featureIds, entrances }`. Polygons that share a name and number are merged into one place
- Points of interest: `{ id: 'p<osm id>', kind: 'poi', cat, name, center, tags, host }`. `host` is the building the point sits inside, if any

- Grounds: `{ id: 'g<osm id>', kind: 'ground', ground: 'lawn' | 'field' | ..., name, sport, center }`. Only named lawns, fields, courts and water become places; unnamed ones are drawn but not tappable

Lookups: `byId`, `byBldg` (building number, preferring the main structure such as `052-0` over annexes), `byFeature` (map polygon to place), `byGround` (grounds id to place).

## Floors and rooms

`rooms.json` is optional and loads after the map is ready (`campus.loadRooms()`), then the sheet re-renders. The place view shows floor count, opening year, one row per floor with its room range, and a link to the official plan. Event and class rows show the floor next to the room number. The data format is in [data.md](data.md#roomsjson).

Showing a floor (`showFloor` in `main.js`): floors that are placed on the map and have at least `MIN_WALLS` wall segments get a "Show rooms" row. Other floors are listed with "No layout". When two map buildings share a code, the plan belongs to only one of them: `campus.indoor` checks that the walls fall inside the building's own outline and otherwise marks the place `noIndoor`, so its rows switch to "No layout" and a toast explains. Tapping it loads that building's wall file through `campus.indoor(place)` and hands the lines and room points to `mapview.setIndoor`. The map then hides the building's 3D block (a filter on the `campus-buildings` layer), draws a flat floor (`indoor-floor`), the walls (`indoor-walls`) and room numbers (`indoor-rooms`). "Back to 3D" calls `setIndoor(null)`. `S.floor` holds the plan page being shown and `S.room` a room to highlight.

## Events on the map

Every event that has not finished is in the Events list, whether or not it can be put on the map. `eventState(e)` in `main.js` compares the device clock with the event's start and end: `upcoming`, `live` (green dot and "Live" under the time, green pin on the map) or `past` (left out of the list, the map, the Explore tab and building sheets). If the events file is for an earlier day, every event counts as past. A 30-second timer re-renders the sheet and pins when any event changes state. Events with no matching building open their link instead.

After `rooms.json` loads, `placeEvents()` gives every event that has a building a coordinate: its room if that floor has a layout, else the building centre. The event card says which of the two happened. The Events tab shows one pin per event labelled with its start time. Events at the same spot fan out in a small circle instead of stacking.

Opening an event (`openEvent`) opens its building with an event card on top. If the room is known the building opens on that floor with the room pinned. While a building is open, only its own events are pinned, and with a floor showing, only the events on that floor.

## Routing

`graph.js` snaps path coordinates to a roughly 1 m grid so that lines sharing an OSM node connect. Only the largest connected piece of the network is used, so any two points are reachable. Stairs and service roads cost more than their length, which makes routes prefer walkways.

A route ends at `campus.target(place)`: a mapped main entrance, else any entrance, else the building corner closest to the path network. Walking time uses 1.35 m/s (`WALK_MPS` in `geo.js`).

Directions flow:

1. "Directions" on a place. If the user is located on campus the route is `[me, place]`
2. Otherwise the route has one stop and the app asks for a start. The first place picked is put in front
3. Further stops are appended. Stops can be removed or reversed

## Map

`mapview.js` fetches the basemap style, removes its 3D building layers and appends the campus layers: grounds (lawns, fields, courts, track, water, pools), paths, route line, extruded buildings, labels. Grounds sit under everything else so paths and buildings draw over them. If the basemap cannot be fetched the campus data is drawn on a plain background, so the map still works.

Selection uses MapLibre feature state (`selected`) on the building polygons. Point markers, route stop letters and the user dot are DOM markers so they always sit above the 3D buildings. The route line is drawn beneath buildings on purpose so it reads as going around them.

Terrain (trial): the mountain button, or `?terrain=1` in the URL, turns on real ground heights from AWS Terrain Tiles (`dem` source, `map.setTerrain`) and a hillshade layer. Buildings, grounds, paths and markers sit on the slope automatically. Campus relief is small next to the hills (about 40 m across campus against 320 m hilltops), so true height looks flat. The `campusdem://` protocol in `mapview.js` rewrites each elevation tile as it loads: heights between `terrain.base` and `terrain.top` in `campus.json` (85 m and 145 m for Cal Poly, the campus band from Slack Street to the red-brick dorms) are stretched by `terrain.factor` (2.5). Everything above the band is lifted by the same amount, so the hills keep their shape and there are no seams. Remove `terrain` from `campus.json` to show true height. It is off by default. To remove it, delete the `dem`/`dem-shade` sources, the `hillshade` layer, `toggleTerrain` and the `#terrain` button.

The camera keeps the focus point in the visible area above the sheet using the sheet height passed to `setBottomPadding`.

## URLs

- `?campus=<id>` selects the campus pack. Default is `calpoly`
- `#p=<place id>` opens a place. This is what "Share" sends

## Storage

The imported schedule is kept in `localStorage` under `campusmap:ics:<campus id>`. Nothing leaves the device.

## Offline

`public/sw.js` is a service worker. `main.js` registers it in production builds only, so it never caches anything during `pnpm dev`.

What it stores:

- **The app**: after the first load the page tells the worker which files it loaded, and the worker saves them along with every file named in the campus manifest, including `rooms.json`
- **The basemap**: both light and dark styles, icons, label fonts, and the map tiles covering the campus bounds at zoom 13 and 14. MapLibre scales those tiles up for closer zooms, so the whole campus is covered
- **Anything else from the tile server** is saved as it is viewed, up to 800 entries

How requests are answered:

| Request | Rule |
| --- | --- |
| `/assets/*` (hashed build files), tiles, fonts, icons | Saved copy if there is one, else network |
| The page, campus pack files, basemap styles | Network first. Falls back to the saved copy when offline or after 3 seconds |

When everything is saved the worker replies and `main.js` sets `data-offline="ready"` on `<html>`. That is roughly 5 MB.

Works offline: the map, search, places, categories, directions, the schedule, location. Room layouts work offline for buildings whose floors were opened while online; they are not saved ahead of time. Does not: event links, and events only refresh when online.

To throw away everything saved on users' devices after a breaking change, bump `VERSION` at the top of `public/sw.js`.

To test: `pnpm build && pnpm preview`, load the page, wait a few seconds, then in Chrome DevTools set Network to Offline and reload. To reset, DevTools, Application, Storage, "Clear site data".

## Testing by hand

Chrome DevTools device toolbar at 390x844 covers most of it. Use the Sensors panel to set a location on campus, for example latitude 35.3005, longitude -120.6625.

Flows worth checking after a change: search then open a place, show a floor and go back to 3D, directions with and without location, a category chip, the sample schedule, the events tab, opening an event that has a room.
