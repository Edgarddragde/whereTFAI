# Architecture

The site is fully static: HTML, CSS, JS and a few JSON files. There is no server and no database. Everything, including routing, runs in the browser.

Source files carry no comments by convention. This document is the explanation.

## Stack

- **Vite** for dev server and build
- **Vue 3** for the UI: single-file components with `<script setup>`. No router and no Pinia; app state is one `reactive()` object
- **MapLibre GL JS 5** for the map (pinned to v5; v6 changed its packaging)
- **OpenFreeMap** for basemap tiles and fonts (free, no API key)

## Folders

```
src/
  main.js            mounts App.vue on #root
  App.vue            page layout, picks the sheet view
  style.css          shared styles: colours, rows, badges, buttons, map markers
  lib/               plain JS, no Vue: data, map, routing, parsing
  store/             app state and every action that changes it
  components/        shell pieces: search bar, chips, map buttons, sheet, tab bar, toast
    rows/            small pieces reused across views
    views/           one component per sheet screen
```

The rule: **`lib/` knows nothing about Vue or the UI, `store/` knows nothing about components, components only read state and call store functions.** A component never changes the map directly; it calls a store function that does.

### `src/lib`

| File | Responsibility |
| --- | --- |
| `campus.js` | Loads a campus pack and builds the indexes: places, search, event and schedule matching, route targets |
| `mapview.js` | The MapLibre map: style, 3D buildings, labels, markers, route line, camera |
| `graph.js` | Walking graph built from path lines, shortest path (Dijkstra with a binary heap) |
| `ics.js` | Reads `.ics` calendar files into a list of class meetings |
| `categories.js` | Category list: label, Lucide icon, colour |
| `geo.js` | Distance, centroid, point-in-polygon, formatting |

### `src/store`

| File | Responsibility |
| --- | --- |
| `state.js` | The state object `S`, constants (`MIN_WALLS`, day names), and the loaded `campus` and map `mv` |
| `navigation.js` | Every user action: open a place, tabs, categories, search, floors, events, the route, share |
| `display.js` | Read-only helpers views share: place subtitles and badges, room labels, event state, event labels |
| `schedule.js` | Import, save, load and remove the class schedule |
| `location.js` | Geolocation |
| `sheet.js` | Bottom sheet position (`peek`, `half`, `full`) and drag handling |
| `toast.js` | The toast message |
| `boot.js` | Startup: load campus, create the map, keep map pins and padding in step with state, clock, service worker |

### `src/components`

| Component | What |
| --- | --- |
| `SearchBar`, `CategoryChips`, `MapControls`, `TabBar`, `ToastMessage` | The fixed pieces around the map |
| `BottomSheet` | The sheet container. Position comes from `store/sheet.js` |
| `SheetPanel` | Header (drag handle, title, subtitle, close) plus scrolling body. Every view wraps its content in it |
| `views/*View` | One per sheet screen: `Explore`, `Search`, `Category`, `Place`, `Route`, `Events`, `Schedule`, and `Loading` |
| `rows/PlaceRow` | A tappable place: badge, name, subtitle, walking minutes |
| `rows/EventRow`, `EventTime`, `EventCard` | An event in a list, its time with the Live dot, the card on top of a building |
| `rows/FloorList` | The Floors section of a building |

Styles live with the component that owns them, in an unscoped `<style>` block. Anything used by several components (`.row`, `.badge`, `.btn`, `.time`, `h3`, map markers) stays in `src/style.css`.

## Screen layout

```
search bar + category chips     #top      SearchBar, CategoryChips
map (full screen)               #map
floating buttons (2D/3D, me)    #fabs     MapControls
bottom sheet                    #sheet    BottomSheet > the current view
tab bar                         #tabs     TabBar
```

On screens wider than 760px the same phone UI docks to the left over a full-width map.

## State and rendering

`store/state.js` holds one reactive object `S`:

- `status`: `loading`, `ready` or `failed`
- `tab`: `explore`, `events` or `schedule`
- `view`: what the sheet shows. A tab, or an overlay: `search`, `category`, `place`, `route`
- `place`, `floor`, `room`, `card`: the selected place, the floor plan shown, the room highlighted, and the event or class card shown on top
- `cat`, `query`, `pick`: active category, search text, true while search is being used to choose a route stop
- `me`, `onCampus`, `locating`: the user's position, whether it is inside the campus bounds, the locate button state
- `stops`, `legs`: the current route. `legs[i]` is the walk from stop `i-1` to stop `i`
- `classes`, `day`: the imported schedule and selected weekday
- `terrain`, `is3D`: map button states
- `now`: the clock, updated every 30 seconds. Event states are computed from it, so Live dots and finished events update by themselves
- `rev`: bumped when data outside Vue changes (rooms file loaded, a floor plan loaded). Helpers in `display.js` read it so views refresh

`App.vue` maps `S.view` to a view component. `go(view, snap)` in `navigation.js` switches view and moves the sheet. The view is keyed by view and place, so opening another place starts a fresh view scrolled to the top.

Map pins are derived, not pushed: `boot.js` computes the pin list from `S` (building events, category points or the day's events) and calls `mv.setMarkers` only when the list actually changes.

Campus data (places, events, the campus object, the map) is wrapped in `markRaw`, so Vue never proxies it. That keeps identity checks like `S.stops.includes(place)` working and keeps large GeoJSON out of the reactivity system.

To add a screen: make `components/views/NameView.vue` wrapping its content in `<SheetPanel>`, add it to `VIEWS` in `App.vue`, and call `go('name', 'half')` from a store function. To add a behaviour: add a function to `store/navigation.js` and call it from the component's `@click`.

Text from data is rendered with `{{ }}`, which Vue escapes. Do not use `v-html` for data.

## Places

`campus.js` turns the data into **places**, the one shape the UI works with:

- Buildings: `{ id: 'b<osm id>', kind: 'building', name, bldg, number, center, ring, featureIds, entrances }`. Polygons that share a name and number are merged into one place
- Points of interest: `{ id: 'p<osm id>', kind: 'poi', cat, name, center, tags, host }`. `host` is the building the point sits inside, if any

- Grounds: `{ id: 'g<osm id>', kind: 'ground', ground: 'lawn' | 'field' | ..., name, sport, center }`. Only named lawns, fields, courts and water become places; unnamed ones are drawn but not tappable. The exception is courts with a known sport: an unnamed court is named after it (`SPORT_NAMES` in `src/lib/campus.js`: Basketball court, Volleyball court, Tennis court), so it gets a map label and shows in search

Lookups: `byId`, `byBldg` (building number, preferring the main structure such as `052-0` over annexes), `byFeature` (map polygon to place), `byGround` (grounds id to place).

## Floors and rooms

`rooms.json` is optional and loads after the map is ready (`campus.loadRooms()`), then the sheet re-renders. The place view shows floor count, opening year, one row per floor with its room range, and a link to the official plan. Event and class rows show the floor next to the room number. The data format is in [data.md](data.md#roomsjson).

Showing a floor (`showFloor` in `store/navigation.js`, rows in `components/rows/FloorList.vue`): floors that are placed on the map and have at least `MIN_WALLS` wall segments get a "Show rooms" row. Other floors are listed with "No layout". When two map buildings share a code, the plan belongs to only one of them: `campus.indoor` checks that the walls fall inside the building's own outline and otherwise marks the place `noIndoor`, so its rows switch to "No layout" and a toast explains. Tapping it loads that building's wall file through `campus.indoor(place)` and hands the lines and room points to `mapview.setIndoor`. The map then hides the building's 3D block (a filter on the `campus-buildings` layer), draws a flat floor (`indoor-floor`), the walls (`indoor-walls`) and room numbers (`indoor-rooms`). "Back to 3D" calls `setIndoor(null)`. `S.floor` holds the plan page being shown and `S.room` a room to highlight.

## Events on the map

Every event that has not finished is in the Events list, whether or not it can be put on the map. `eventState(e)` in `store/display.js` compares the device clock with the event's start and end: `upcoming`, `live` (green dot and "Live" under the time, green pin on the map) or `past` (left out of the list, the map, the Explore tab and building sheets). If the events file is for an earlier day, every event counts as past. `S.now` is updated every 30 seconds, so the sheet and pins follow as soon as an event changes state. Events with no matching building open their link instead.

After `rooms.json` loads, `placeEvents()` gives every event that has a building a coordinate: its room if that floor has a layout, else the building centre. The event card says which of the two happened. The Events tab shows one pin per event labelled with its start time. Events at the same spot fan out in a small circle instead of stacking.

Opening an event (`openEvent`) or a class from the schedule (`openClass`) opens its building with a card on top. Both use `roomOnMap` to find the room and `openRoom` to show it. If the room is known the building opens on that floor with the room pinned. While a building is open, only its own events are pinned, and with a floor showing, only the events on that floor.

## Routing

The graph is built from the paths in `map.geojson` plus the streets in `roads.geojson` (streets already in the paths are skipped), so a route can follow Perimeter Road or Grand Avenue where there is no separate footway. `graph.js` snaps path coordinates to a roughly 1 m grid so that lines sharing an OSM node connect. Only the largest connected piece of the network is used, so any two points are reachable. Stairs cost 1.6 times their length, service roads and streets 1.15 times, which makes routes prefer walkways.

A route ends at `campus.target(place)`: a mapped main entrance, else any entrance, else the building corner closest to the path network. Walking time uses 1.35 m/s (`WALK_MPS` in `geo.js`).

Directions flow:

1. "Directions" on a place. If the user is located on campus the route is `[me, place]`
2. Otherwise the route has one stop and the app asks for a start. The first place picked is put in front
3. Further stops are appended. Stops can be removed or reversed

"Show <day> route" in the schedule builds the stops with `classStop`: one stop per class, named with the room, carrying the room point (`at`) when the floor has a layout. The walking line ends at the building entrance (`coordOf`); the stop letter sits on the room (`stopCoord`). Two classes in a row in the same building stay two stops, with a "Same building" leg and no walking line between them. Tapping such a stop opens the class like an event, on its floor with the room pinned.

The route line and stop letters are drawn only while the route screen is open or a stop is being picked (`syncRoute` in `store/boot.js`). Other screens hide them; the stops stay in state, so "Continue your route" brings them back. Stops in the same building fan out in a small circle so no letter hides another.

## Map

`mapview.js` fetches the basemap style, removes its 3D building layers and appends the campus layers: grounds (lawns, fields, courts, track, water, pools), paths, route line, extruded buildings, labels. Grounds sit under everything else so paths and buildings draw over them.

Colours by shape (`PALETTE`, light and dark):

| Shape | Look |
| --- | --- |
| Buildings | One colour, named and unnamed slightly different |
| Lawns and fields | Green outline only, no fill (`GREEN` in `mapview.js`). A selected one gets a faint fill. They stay tappable because the fill layer is still there, just transparent |
| Courts, track, water, pools | Filled |
| Walkways and streets | One thin grey line style. Walkways come from `map.geojson` (`campus-paths`, service roads left out), streets from `roads.geojson` (`campus-streets`) | If the basemap cannot be fetched the campus data is drawn on a plain background, so the map still works.

Selection uses MapLibre feature state (`selected`) on the building polygons. Point markers, route stop letters and the user dot are DOM markers so they always sit above the 3D buildings. The route line is drawn beneath buildings on purpose so it reads as going around them.

Terrain (trial): the mountain button, or `?terrain=1` in the URL, turns on real ground heights from AWS Terrain Tiles (`dem` source, `map.setTerrain`) and a hillshade layer. Buildings, grounds, paths and markers sit on the slope automatically. Campus relief is small next to the hills (about 40 m across campus against 320 m hilltops), so true height looks flat. The `campusdem://` protocol in `mapview.js` rewrites each elevation tile as it loads: heights between `terrain.base` and `terrain.top` in `campus.json` (85 m and 145 m for Cal Poly, the campus band from Slack Street to the red-brick dorms) are stretched by `terrain.factor` (2.5). Everything above the band is lifted by the same amount, so the hills keep their shape and there are no seams. The rewrite lives in `src/lib/dem.js`, which decodes and re-encodes the PNG tiles itself instead of drawing them on a canvas. Safari (on iOS by default, and in private windows on desktop) adds random noise to canvas pixel reads to block fingerprinting. One unit of noise in the red channel of a Terrarium tile is 256 m, so canvas-based decoding turned the campus into spikes and threw the camera off on iPhones. Never read DEM pixels through a canvas. Remove `terrain` from `campus.json` to show true height. It is off by default. To remove it, delete the `dem`/`dem-shade` sources, the `hillshade` layer, `toggleTerrain` and the `#terrain` button.

The camera keeps the focus point in the visible area above the sheet using the sheet height passed to `setBottomPadding`.

## URLs

- `?campus=<id>` selects the campus pack. Default is `calpoly`
- `#p=<place id>` opens a place. This is what "Share" sends

## Storage

The imported schedule is kept in `localStorage` under `campusmap:ics:<campus id>`. Nothing leaves the device.

## Offline

`public/sw.js` is a service worker. `store/boot.js` registers it in production builds only, so it never caches anything during `pnpm dev`.

What it stores:

- **The app**: after the first load the page tells the worker which files it loaded, and the worker saves them along with every file named in the campus manifest, including `rooms.json`
- **The basemap**: both light and dark styles, icons, label fonts, and the map tiles covering the campus bounds at zoom 13 and 14. MapLibre scales those tiles up for closer zooms, so the whole campus is covered
- **Anything else from the tile server** is saved as it is viewed, up to 800 entries

How requests are answered:

| Request | Rule |
| --- | --- |
| `/assets/*` (hashed build files), tiles, fonts, icons | Saved copy if there is one, else network |
| The page, campus pack files, basemap styles | Network first. Falls back to the saved copy when offline or after 3 seconds |

When everything is saved the worker replies and `store/boot.js` sets `data-offline="ready"` on `<html>`. That is roughly 5 MB.

Works offline: the map, search, places, categories, directions, the schedule, location. Room layouts work offline for buildings whose floors were opened while online; they are not saved ahead of time. Does not: event links, and events only refresh when online.

To throw away everything saved on users' devices after a breaking change, bump `VERSION` at the top of `public/sw.js`.

To test: `pnpm build && pnpm preview`, load the page, wait a few seconds, then in Chrome DevTools set Network to Offline and reload. To reset, DevTools, Application, Storage, "Clear site data".

## Testing by hand

Chrome DevTools device toolbar at 390x844 covers most of it. Use the Sensors panel to set a location on campus, for example latitude 35.3005, longitude -120.6625.

Flows worth checking after a change: search then open a place, show a floor and go back to 3D, directions with and without location, a category chip, the sample schedule, the events tab, opening an event that has a room.

## Icons

All icons come from [Lucide](https://lucide.dev/guide/packages/lucide-vue) through `@lucide/vue`; the app has no emoji and no hand-drawn SVGs. In a template, import the icon and use it as a component: `<X :size="18" />`. Icons kept in data (`CATEGORIES`, `GROUNDS` and the sport icons in `display.js`, the place facts in `PlaceView.vue`) are wrapped in `markRaw` and drawn with `<component :is="icon" />`. Map markers are plain DOM elements, so `mapview.js` draws a marker's `icon` with Vue's `render(h(icon, { size }), el)`; a marker without `icon` uses `html`. Pick icons at [lucide.dev/icons](https://lucide.dev/icons) and import them by their PascalCase name.
