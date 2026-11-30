// Campus map: draw data, locate user, measure distances, check campus boundary.

// ---- geometry helpers (ported from verified python) ----
function haversine(a, b) { // a,b = [lon,lat] -> meters
  const R = 6371000, rad = Math.PI / 180;
  const p1 = a[1] * rad, p2 = b[1] * rad;
  const dp = (b[1] - a[1]) * rad, dl = (b[0] - a[0]) * rad;
  const x = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

function centroid(polygon) { // Polygon coords -> [lon,lat]
  const ring = polygon[0];
  let x = 0, y = 0;
  for (const p of ring) { x += p[0]; y += p[1]; }
  return [x / ring.length, y / ring.length];
}

function convexHull(pts) { // Andrew's monotone chain
  const P = [...new Set(pts.map(p => p.join(',')))].map(s => s.split(',').map(Number));
  P.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (P.length < 3) return P;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [];
  for (const p of P) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  const up = [];
  for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

function pointInPolygon(pt, poly) { // ray casting
  const [x, y] = pt; let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function fmt(m) { return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(2)} km`; }
const setStatus = s => { document.getElementById('status').textContent = s; };

// ---- path graph + Dijkstra (verified in python: ~5.3k nodes, 83% connected) ----
const SNAP = 1e5; // 5 decimals (~1m) node-snapping grid
const nodeKey = c => `${Math.round(c[0] * SNAP)},${Math.round(c[1] * SNAP)}`;
const keyToCoord = k => k.split(',').map(n => Number(n) / SNAP);

const graph = new Map();       // key -> Map(neighborKey -> weight meters)
const nodeCoords = new Map();  // key -> [lon,lat]
const component = new Map();    // key -> component id
let mainComponent = -1;         // id of the largest connected component

function addEdge(a, b) {
  const ka = nodeKey(a), kb = nodeKey(b);
  if (ka === kb) return;
  nodeCoords.set(ka, a); nodeCoords.set(kb, b);
  const w = haversine(a, b);
  if (!graph.has(ka)) graph.set(ka, new Map());
  if (!graph.has(kb)) graph.set(kb, new Map());
  const ea = graph.get(ka), eb = graph.get(kb);
  if (w < (ea.get(kb) ?? Infinity)) ea.set(kb, w);
  if (w < (eb.get(ka) ?? Infinity)) eb.set(ka, w);
}

function buildGraph(pathFeatures) {
  for (const f of pathFeatures) {
    const cs = f.geometry.coordinates;
    for (let i = 0; i < cs.length - 1; i++) addEdge(cs[i], cs[i + 1]);
  }
  labelComponents();
}

// Flood-fill connected components, remember the biggest (most of campus lives there).
function labelComponents() {
  let cid = 0, bestSize = -1;
  for (const start of graph.keys()) {
    if (component.has(start)) continue;
    const stack = [start]; component.set(start, cid); let size = 0;
    while (stack.length) {
      const u = stack.pop(); size++;
      for (const v of graph.get(u).keys()) if (!component.has(v)) { component.set(v, cid); stack.push(v); }
    }
    if (size > bestSize) { bestSize = size; mainComponent = cid; }
    cid++;
  }
}

// Snap to the nearest node IN THE LARGEST COMPONENT so both endpoints are always
// routable to each other (small detached fragments would otherwise give "no route").
function nearestNode(pt) {
  let best = null, bd = Infinity;
  for (const [k, c] of nodeCoords) {
    if (component.get(k) !== mainComponent) continue;
    const dx = c[0] - pt[0], dy = c[1] - pt[1], dd = dx * dx + dy * dy;
    if (dd < bd) { bd = dd; best = k; }
  }
  return best;
}

function dijkstra(startKey, goalKey) {
  const dist = new Map([[startKey, 0]]);
  const prev = new Map();
  const visited = new Set();
  // simple array-based priority frontier (ok at this scale)
  const frontier = new Map([[startKey, 0]]);
  while (frontier.size) {
    let u = null, ud = Infinity;
    for (const [k, dd] of frontier) if (dd < ud) { ud = dd; u = k; }
    frontier.delete(u);
    if (u === goalKey) break;
    if (visited.has(u)) continue;
    visited.add(u);
    for (const [v, w] of graph.get(u)) {
      if (visited.has(v)) continue;
      const nd = ud + w;
      if (nd < (dist.get(v) ?? Infinity)) { dist.set(v, nd); prev.set(v, u); frontier.set(v, nd); }
    }
  }
  if (!dist.has(goalKey)) return null;
  const keys = [goalKey];
  while (keys[keys.length - 1] !== startKey) keys.push(prev.get(keys[keys.length - 1]));
  return { dist: dist.get(goalKey), coords: keys.reverse().map(keyToCoord) };
}

// Route between two free points: snap each to nearest graph node, run dijkstra,
// stitch the little connector segments. Returns {dist, coords} or null if no route.
function route(from, to) {
  if (!nodeCoords.size) return null;
  const sk = nearestNode(from), gk = nearestNode(to);
  const mid = dijkstra(sk, gk);
  if (!mid) return null;
  const sc = keyToCoord(sk), gc = keyToCoord(gk);
  const connIn = haversine(from, sc), connOut = haversine(gc, to);
  return { dist: mid.dist + connIn + connOut, coords: [from, ...mid.coords, to] };
}

// ---- themes (colors, line widths, background only — no structural changes) ----
// Each theme maps layer paint-properties to values. applyTheme() only ever calls
// setPaintProperty on layers that already exist, so switching cannot break routing.
const THEMES = {
  dark: {
    label: 'Dark (default)',
    bg: '#111',
    buildingFill: '#38bdf8', buildingOpacity: 0.5, buildingOutline: '#0ea5e9',
    pathColor: '#f59e0b', pathWidth: 1.5,
    routeColor: '#ef4444', routeWidth: 3,
    stopFill: '#22c55e', stopStroke: '#ffffff'
  },
  light: {
    label: 'Light paper',
    bg: '#f3f1ea',
    buildingFill: '#c9b89a', buildingOpacity: 0.7, buildingOutline: '#8a7a5c',
    pathColor: '#7a7a7a', pathWidth: 1.2,
    routeColor: '#1d4ed8', routeWidth: 3.5,
    stopFill: '#dc2626', stopStroke: '#ffffff'
  },
  blueprint: {
    label: 'Blueprint',
    bg: '#0b2545',
    buildingFill: '#13315c', buildingOpacity: 0.85, buildingOutline: '#8ecae6',
    pathColor: '#8ecae6', pathWidth: 1,
    routeColor: '#ffd166', routeWidth: 3,
    stopFill: '#ffd166', stopStroke: '#0b2545'
  },
  neon: {
    label: 'Neon night',
    bg: '#05050a',
    buildingFill: '#ff2bd1', buildingOpacity: 0.25, buildingOutline: '#ff2bd1',
    pathColor: '#00f5d4', pathWidth: 2,
    routeColor: '#fee440', routeWidth: 4,
    stopFill: '#00f5d4', stopStroke: '#05050a'
  },
  mono: {
    label: 'Mono grey',
    bg: '#1a1a1a',
    buildingFill: '#5a5a5a', buildingOpacity: 0.6, buildingOutline: '#808080',
    pathColor: '#bdbdbd', pathWidth: 1.3,
    routeColor: '#ffffff', routeWidth: 3,
    stopFill: '#ffffff', stopStroke: '#1a1a1a'
  }
};

function applyTheme(name) {
  const t = THEMES[name] || THEMES.dark;
  map.setPaintProperty('bg', 'background-color', t.bg);
  map.setPaintProperty('buildings', 'fill-color', t.buildingFill);
  map.setPaintProperty('buildings', 'fill-opacity', t.buildingOpacity);
  map.setPaintProperty('buildings', 'fill-outline-color', t.buildingOutline);
  map.setPaintProperty('buildings-3d', 'fill-extrusion-color', t.buildingFill);
  map.setPaintProperty('paths', 'line-color', t.pathColor);
  map.setPaintProperty('paths', 'line-width', t.pathWidth);
  map.setPaintProperty('measure-line', 'line-color', t.routeColor);
  map.setPaintProperty('measure-line', 'line-width', t.routeWidth);
  map.setPaintProperty('measure-pt', 'circle-color', t.stopFill);
  map.setPaintProperty('measure-pt', 'circle-stroke-color', t.stopStroke);
}

// ---- 3D buildings toggle (off by default) ----
// Shows the fill-extrusion layer, hides the flat building fill, and tilts the camera.
// Off reverts to the flat top-down map. Safe: only toggles visibility + camera.
let is3D = false;
function apply3D(on) {
  is3D = on;
  if (!map.getLayer('buildings-3d') || !map.getLayer('buildings')) return;
  map.setLayoutProperty('buildings-3d', 'visibility', on ? 'visible' : 'none');
  map.setLayoutProperty('buildings', 'visibility', on ? 'none' : 'visible');
  if (on && map.getPitch() < 1) map.easeTo({ pitch: 55, duration: 500 });
  if (!on && map.getPitch() > 1) map.easeTo({ pitch: 0, duration: 500 });
}

// ---- basemaps ----
// Two kinds of basemap:
//   kind:'layer'  -> a raster/empty basemap added as one layer BENEATH the data
//                    (none, osm-raster). Does not disturb the data layers.
//   kind:'style'  -> a full vector style (OpenFreeMap). Needs map.setStyle(), which
//                    replaces everything, so we re-add the data layers on 'style.load'.
const DATA_LAYERS = ['buildings', 'paths', 'measure-line', 'measure-pt'];
const firstDataLayer = () => DATA_LAYERS.find(id => map.getLayer(id)); // insert-before anchor

const BASEMAPS = {
  none: { kind: 'layer', label: 'None (void)', add() { return { sourceIds: [], layerIds: [] }; } },
  'osm-raster': {
    kind: 'layer', label: 'OpenStreetMap (raster)',
    add(map) {
      map.addSource('basemap-osm', {
        type: 'raster',
        tiles: ['https://a.tile.openstreetmap.org/{z}/{x}/{y}.png',
          'https://b.tile.openstreetmap.org/{z}/{x}/{y}.png',
          'https://c.tile.openstreetmap.org/{z}/{x}/{y}.png'],
        tileSize: 256, maxzoom: 19, attribution: '© OpenStreetMap contributors'
      });
      map.addLayer({ id: 'basemap-osm-layer', type: 'raster', source: 'basemap-osm' }, firstDataLayer());
      return { sourceIds: ['basemap-osm'], layerIds: ['basemap-osm-layer'] };
    }
  },
  // Vector styles from OpenFreeMap (free, no API key). These swap the whole style.
  'vector-liberty':  { kind: 'style', label: 'OpenFreeMap Liberty (vector)',  url: 'https://tiles.openfreemap.org/styles/liberty' },
  'vector-positron': { kind: 'style', label: 'OpenFreeMap Positron (vector)', url: 'https://tiles.openfreemap.org/styles/positron' },
  'vector-dark':     { kind: 'style', label: 'OpenFreeMap Dark (vector)',     url: 'https://tiles.openfreemap.org/styles/dark' }
};

let activeLayerBasemap = { sourceIds: [], layerIds: [] }; // tracks the layer-kind basemap only
let onVectorStyle = false;   // true while an OpenFreeMap vector style is loaded

function clearLayerBasemap() {
  for (const id of activeLayerBasemap.layerIds) if (map.getLayer(id)) map.removeLayer(id);
  for (const id of activeLayerBasemap.sourceIds) if (map.getSource(id)) map.removeSource(id);
  activeLayerBasemap = { sourceIds: [], layerIds: [] };
}

// Add the layer-kind basemap (none/osm-raster) beneath the data layers.
function addLayerBasemap(name) {
  clearLayerBasemap();
  const entry = BASEMAPS[name] || BASEMAPS.none;
  activeLayerBasemap = entry.add(map) || { sourceIds: [], layerIds: [] };
}

function setBasemap(name) {
  const entry = BASEMAPS[name] || BASEMAPS.none;

  if (entry.kind === 'style') {
    // Switch to a full vector style. Use transformStyle to INJECT our data source +
    // layers onto the end of the fetched style (so they render on top) BEFORE the
    // style is committed — avoids any style.load race and guarantees the data shows.
    onVectorStyle = true;
    activeLayerBasemap = { sourceIds: [], layerIds: [] };
    map.setStyle(entry.url, {
      transformStyle: (previous, next) => ({
        ...next,
        sources: { ...next.sources, ...dataSources() },
        layers: [...next.layers, ...dataLayerDefs()]
      })
    });
    // theme + route redraw after the new style is live (sources/layers already present)
    map.once('style.load', () => { addDataLayers(); });
    return;
  }

  // layer-kind target (none / osm-raster)
  if (onVectorStyle) {
    // Coming back from a vector style: restore the empty style, then re-add data + basemap.
    onVectorStyle = false;
    map.setStyle(EMPTY_STYLE);
    map.once('style.load', () => { addDataLayers(); addLayerBasemap(name); });
  } else {
    // Already on the empty style with data present: just swap the layer basemap.
    addLayerBasemap(name);
  }
}

const EMPTY_STYLE_NAME = 'empty';
const EMPTY_STYLE = { version: 8, name: EMPTY_STYLE_NAME, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#111' } }] };

// ---- map ----
const map = new maplibregl.Map({
  container: 'map',
  style: EMPTY_STYLE,
  center: [-120.6625, 35.3040], zoom: 14
});

const geolocate = new maplibregl.GeolocateControl({
  positionOptions: { enableHighAccuracy: true },
  trackUserLocation: true, showUserLocation: true
});
map.addControl(geolocate);

// app state
const buildings = {};   // name -> { center:[lon,lat], bldg:'52' }
const byBldg = {};      // '52' -> name  (first building with that number)
let campusHull = [];     // boundary polygon
let myLocation = null;   // [lon,lat] or null
const stops = [];        // ordered list of building names

geolocate.on('geolocate', e => {
  myLocation = [e.coords.longitude, e.coords.latitude];
  const where = pointInPolygon(myLocation, campusHull) ? 'on campus' : 'OFF campus';
  setStatus(`Location set (${where}).`);
});

// Single source of truth for the campus data source + 4 data layers, reused by
// addDataLayers() (imperative) and by transformStyle (declarative, for vector styles).
// Cache-bust the URL so the browser never serves a stale copy after the data changes.
const CAMPUS_DATA_URL = `campus.enriched.geojson?v=${Date.now()}`;
function dataSources() {
  return {
    campus: { type: 'geojson', data: CAMPUS_DATA_URL },
    measure: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }
  };
}
function dataLayerDefs() {
  return [
    { id: 'buildings', type: 'fill', source: 'campus', filter: ['==', ['get', 'kind'], 'building'],
      paint: { 'fill-color': '#38bdf8', 'fill-opacity': 0.5, 'fill-outline-color': '#0ea5e9' } },
    // 3D extrusion of the same buildings. Hidden by default; the 3D toggle shows it
    // and hides the flat 'buildings' fill. Height from 'h' (fallback 8m if absent),
    // base from 'min_h'. coalesce guards against any building missing a height.
    { id: 'buildings-3d', type: 'fill-extrusion', source: 'campus', filter: ['==', ['get', 'kind'], 'building'],
      layout: { visibility: 'none' },
      paint: {
        'fill-extrusion-color': '#38bdf8',
        'fill-extrusion-opacity': 0.85,
        'fill-extrusion-height': ['coalesce', ['to-number', ['get', 'h']], 8],
        'fill-extrusion-base': ['coalesce', ['to-number', ['get', 'min_h']], 0]
      } },
    { id: 'paths', type: 'line', source: 'campus', filter: ['==', ['get', 'kind'], 'path'],
      paint: { 'line-color': '#f59e0b', 'line-width': 1.5 } },
    { id: 'measure-line', type: 'line', source: 'measure', filter: ['==', '$type', 'LineString'],
      paint: { 'line-color': '#ef4444', 'line-width': 3 } },
    { id: 'measure-pt', type: 'circle', source: 'measure', filter: ['==', '$type', 'Point'],
      paint: { 'circle-radius': 6, 'circle-color': '#22c55e', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } }
  ];
}

// Add the campus data source + 4 data layers + theme, then redraw the route.
// Idempotent: safe to call on first load and after a style swap. For vector styles
// the sources/layers are already injected via transformStyle, so the guards skip
// re-adding and this just applies the theme + redraws the route.
function addDataLayers() {
  const srcs = dataSources();
  for (const id of Object.keys(srcs)) if (!map.getSource(id)) map.addSource(id, srcs[id]);
  for (const def of dataLayerDefs()) if (!map.getLayer(def.id)) map.addLayer(def);
  applyTheme(document.getElementById('theme').value);
  apply3D(is3D); // keep 3D on/off consistent after a style swap
  render(); // re-draw current stops/route onto the fresh style
}

// ---- building popups (hover tooltip + click-to-pin) ----
// Formats a building's label gracefully: name + "Building N" when available.
function buildingLabel(props) {
  const name = (props.name || '').trim();
  const bldg = (props.bldg || '').trim();
  const title = name || 'Unnamed building';
  const sub = bldg ? `Building ${bldg}` : '';
  return sub
    ? `<strong>${title}</strong><br><span style="opacity:.7">${sub}</span>`
    : `<strong>${title}</strong>`;
}

// One shared hover popup (follows the cursor) and click-pinned popups.
const hoverPopup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 8 });

// Bind ONCE to BOTH building layer ids ('buildings' flat fill, 'buildings-3d'
// extrusion) so hover + click work identically in 2D and 3D. Only one is visible at
// a time (the 3D toggle hides the other), so handlers never double-fire. MapLibre
// matches layer-scoped handlers by id at event time, so they survive style swaps.
function bindBuildingPopups() {
  const BUILDING_LAYERS = ['buildings', 'buildings-3d'];

  const onMove = e => {
    map.getCanvas().style.cursor = 'pointer';
    hoverPopup.setLngLat(e.lngLat).setHTML(buildingLabel(e.features[0].properties)).addTo(map);
  };
  const onLeave = () => {
    map.getCanvas().style.cursor = '';
    hoverPopup.remove();
  };
  // Click toggles the building as a stop: add if absent, remove if already present.
  // No duplicates. Only named buildings can be stops (routing is keyed by name).
  const onClick = e => {
    const name = (e.features[0].properties.name || '').trim();
    if (!name || !buildings[name]) { setStatus('That building has no name to route to.'); return; }
    const i = stops.indexOf(name);
    if (i >= 0) removeStop(i);   // already a stop -> remove
    else addStop(name);          // not a stop -> add
  };

  for (const layer of BUILDING_LAYERS) {
    map.on('mousemove', layer, onMove);
    map.on('mouseleave', layer, onLeave);
    map.on('click', layer, onClick);
  }
}

map.on('load', () => {
  addDataLayers();
  setBasemap(document.getElementById('basemap').value);
  bindBuildingPopups();

  // Build index, boundary and graph from the RAW geojson (not querySourceFeatures,
  // which returns tile-clipped/fragmented geometry and breaks routing). Runs once;
  // the data model is independent of the map style.
  fetch(CAMPUS_DATA_URL, { cache: 'no-store' }).then(r => r.json()).then(data => {
    const allPts = [];
    const pathFeats = [];
    const entrancesByBldg = {}; // building id -> [{coord, main}]
    const b = new maplibregl.LngLatBounds();
    for (const f of data.features) {
      const g = f.geometry;
      if (!g) continue;
      if (g.type === 'Polygon') {
        for (const p of g.coordinates.flat()) { allPts.push(p); b.extend(p); }
        const name = (f.properties.name || '').trim();
        if (f.properties.kind === 'building' && name && !buildings[name]) {
          const bldg = (f.properties.bldg || '').trim();
          buildings[name] = {
            id: f.properties.id,
            center: centroid(g.coordinates),
            outline: g.coordinates[0],   // outer ring, for path-facing fallback
            bldg
          };
          if (bldg && !byBldg[bldg]) byBldg[bldg] = name;
        }
      } else if (g.type === 'LineString') {
        for (const p of g.coordinates) { allPts.push(p); b.extend(p); }
        if (f.properties.kind === 'path') pathFeats.push(f);
      } else if (g.type === 'Point' && f.properties.kind === 'entrance') {
        const id = f.properties.bldg_id;
        (entrancesByBldg[id] = entrancesByBldg[id] || []).push({
          coord: g.coordinates, main: f.properties.etype === 'main'
        });
      }
    }
    campusHull = convexHull(allPts);
    buildGraph(pathFeats);

    // Choose a routing target per building: a real door if mapped (prefer 'main'),
    // else the outline vertex nearest the path network (path-facing side), else centroid.
    for (const name of Object.keys(buildings)) {
      buildings[name].target = pickTarget(buildings[name], entrancesByBldg[buildings[name].id]);
    }

    if (!b.isEmpty()) map.fitBounds(b, { padding: 20 });
    const withDoors = Object.values(buildings).filter(x => x.hasEntrance).length;
    setStatus(`${Object.keys(buildings).length} buildings (${withDoors} with doors), ${graph.size} path nodes.`);

    loadEvents(); // today's events: list them + pin mappable ones (needs buildings/byBldg)
  });
});

// ---- events (today's Cal Poly events from events.json) ----
let eventData = [];  // [{...event, name|null (matched building), target|null}]

function loadEvents() {
  fetch(`events.json?v=${Date.now()}`, { cache: 'no-store' })
    .then(r => r.json())
    .then(data => {
      eventData = (data.events || []).map(e => {
        const name = matchEventBuilding(e);
        const target = name ? (buildings[name].target || buildings[name].center) : null;
        return { ...e, name, target };
      });
      renderEvents(data.date);
      renderEventPins();
    })
    .catch(() => { document.getElementById('eventInfo').textContent = 'No events.json (run fetch_events.py).'; });
}

// Match an event to a map building. Name first (the event's building_name is more
// specific than the integer id, which collides: 043-0 Rec Center vs 043-A Kinesiology
// both normalize to "43"), then fall back to the normalized number.
function matchEventBuilding(e) {
  if (e.online) return null;
  const bn = (e.building_name || '').trim().toLowerCase();
  if (bn) {
    // exact name
    for (const name of Object.keys(buildings)) {
      if (name.toLowerCase() === bn) return name;
    }
    // containment either way (handles "Recreation Center" vs "Recreation Center ...")
    for (const name of Object.keys(buildings)) {
      const n = name.toLowerCase();
      if (bn.length > 4 && (n.includes(bn) || bn.includes(n))) return name;
    }
  }
  if (e.bldg && byBldg[e.bldg]) return byBldg[e.bldg];  // fallback: number
  return null;
}

function renderEvents(date) {
  const info = document.getElementById('eventInfo');
  const ul = document.getElementById('eventList');
  ul.innerHTML = '';
  const mappable = eventData.filter(e => e.target).length;
  info.textContent = eventData.length
    ? `${date}: ${eventData.length} events, ${mappable} on the map`
    : `No events today (${date || '—'}).`;

  eventData.forEach(e => {
    const li = document.createElement('li');
    if (!e.target) li.className = 'unmappable';
    const loc = e.online ? 'Online'
      : (e.name ? `${e.name}${e.room ? ' · rm ' + e.room : ''}` : (e.building_name || 'Location TBD'));
    li.innerHTML = `<span class="etime">${e.start}</span> ${e.title}<br><span class="eloc">${loc}</span>`;
    if (e.target) li.onclick = () => map.flyTo({ center: e.target, zoom: 18, duration: 800 });
    ul.appendChild(li);
  });
}

// Event pins as DOM Markers: they float above everything (including 3D extrusions,
// which occlude circle layers) and survive basemap/style swaps since they aren't part
// of the map style. Rebuilt whenever eventData changes.
let eventMarkers = [];
function renderEventPins() {
  for (const m of eventMarkers) m.remove();
  eventMarkers = [];
  for (const e of eventData) {
    if (!e.target) continue;
    const el = document.createElement('div');
    el.title = `${e.start} ${e.title}`;
    el.style.cssText = 'width:16px;height:16px;border-radius:50%;background:#a855f7;' +
      'border:2px solid #fff;box-shadow:0 0 4px rgba(0,0,0,.6);cursor:pointer;';
    el.onclick = () => map.flyTo({ center: e.target, zoom: 18, duration: 800 });
    eventMarkers.push(new maplibregl.Marker({ element: el }).setLngLat(e.target).addTo(map));
  }
}

// Decide where a route should aim for a building.
function pickTarget(bldg, entrances) {
  if (entrances && entrances.length) {
    bldg.hasEntrance = true;
    const mains = entrances.filter(e => e.main);
    const pool = mains.length ? mains : entrances;
    // nearest of the preferred pool to the building centroid (stable choice)
    pool.sort((a, b2) => haversine(a.coord, bldg.center) - haversine(b2.coord, bldg.center));
    return pool[0].coord;
  }
  // fallback: outline vertex closest to any path node (approach from the walkway side)
  if (bldg.outline && nodeCoords.size) {
    let best = bldg.center, bd = Infinity;
    for (const v of bldg.outline) {
      const nk = nearestNode(v);
      if (!nk) continue;
      const d = haversine(v, keyToCoord(nk));
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }
  return bldg.center;
}

// ---- search ----
const searchEl = document.getElementById('search');
const resultsEl = document.getElementById('results');

searchEl.addEventListener('input', () => {
  const q = searchEl.value.trim().toLowerCase();
  resultsEl.innerHTML = '';
  if (!q) return;
  Object.keys(buildings).filter(n => n.toLowerCase().includes(q)).slice(0, 8).forEach(name => {
    const li = document.createElement('li');
    li.textContent = name;
    li.onclick = () => { addStop(name); searchEl.value = ''; resultsEl.innerHTML = ''; };
    resultsEl.appendChild(li);
  });
});

// ---- stops list (ordered: add to end, remove any) ----
function addStop(name) {
  stops.push(name);
  render();
}
function removeStop(i) {
  stops.splice(i, 1);
  render();
}

function renderStops() {
  const ul = document.getElementById('stops');
  ul.innerHTML = '';
  stops.forEach((name, i) => {
    const li = document.createElement('li');
    const label = document.createElement('span');
    let legText = '';
    if (i > 0) {
      const d = legDists[i];
      legText = d == null ? ` <span class="leg">(no route)</span>` : ` <span class="leg">(+${fmt(d)})</span>`;
    }
    label.innerHTML = `${i + 1}. ${name}` + legText;
    const btn = document.createElement('button');
    btn.textContent = '✕';
    btn.onclick = () => removeStop(i);
    li.append(label, btn);
    ul.appendChild(li);
  });
}

// ---- draw routes + totals ----
let legDists = [];   // routed distance of each stop->stop leg (legDists[i] = stops[i-1]->stops[i])

function render() {
  const features = [];
  legDists = [];
  let total = 0;

  // stop markers + real routes between consecutive stops.
  // Aim at each building's routing target (door if known, else path-facing point).
  for (let i = 0; i < stops.length; i++) {
    const c = buildings[stops[i]].target || buildings[stops[i]].center;
    features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: c } });
    if (i > 0) {
      const prev = buildings[stops[i - 1]].target || buildings[stops[i - 1]].center;
      const r = route(prev, c);
      if (r) {
        total += r.dist;
        legDists[i] = r.dist;
        features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: r.coords } });
      } else {
        legDists[i] = null; // no path route found
      }
    }
  }

  // me -> first stop, only if on campus
  const totalEl = document.getElementById('total');
  if (stops.length && myLocation) {
    if (!pointInPolygon(myLocation, campusHull)) {
      setStatus('Denied: your location is outside the campus boundary.');
    } else {
      const r = route(myLocation, buildings[stops[0]].target || buildings[stops[0]].center);
      features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: myLocation } });
      if (r) {
        features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: r.coords } });
        setStatus(`You → ${stops[0]}: ${fmt(r.dist)} (walking)`);
      } else {
        setStatus(`No path route from you to ${stops[0]}.`);
      }
    }
  }

  totalEl.textContent = stops.length > 1 ? `Route total: ${fmt(total)}` : '';
  map.getSource('measure').setData({ type: 'FeatureCollection', features });
  renderStops(); // refresh leg labels now that routes are computed
}

// ---- calendar (.ics) schedule ----
// Parsed class events kept here so we can re-filter by day without re-reading the file.
let scheduleEvents = [];   // [{summary, desc, startMin, startStr, days:Set, loc, bldg, name, matched}]
const unmatched = [];      // events whose location could not be matched to a building

const DAYNAMES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

function unfold(text) {           // RFC5545: lines starting with space/tab continue previous
  return text.replace(/\r?\n[ \t]/g, '');
}

function parseICS(text) {
  const lines = unfold(text).split(/\r?\n/);
  const events = [];
  let cur = null;
  for (const ln of lines) {
    if (ln === 'BEGIN:VEVENT') cur = {};
    else if (ln === 'END:VEVENT') { if (cur) events.push(cur); cur = null; }
    else if (cur && ln.includes(':')) {
      const idx = ln.indexOf(':');
      const key = ln.slice(0, idx).split(';')[0];
      cur[key] = ln.slice(idx + 1);
    }
  }
  return events;
}

function dtStartMinutes(v) {       // "20270125T073000" -> minutes since midnight (local clock time)
  const m = v.match(/\d{8}T(\d{2})(\d{2})/);
  return m ? +m[1] * 60 + +m[2] : null;
}
function dtStartHHMM(v) {
  const m = v.match(/\d{8}T(\d{2})(\d{2})/);
  return m ? `${m[1]}:${m[2]}` : '';
}
function rruleDays(v) {             // "...BYDAY=TU,TH..." -> Set{'TU','TH'}
  const m = (v || '').match(/BYDAY=([A-Z,]+)/);
  return new Set(m ? m[1].split(',') : []);
}

// Extract building number from a LOCATION string: "Erhart Agriculture 010 -0226" -> "10".
function locBldg(loc) {
  const m = loc.match(/\b(\d{2,3})\s*-\s*\d+/);
  return m ? String(+m[1]) : '';
}
// Name fallback: strip trailing room digits, match against known building names.
function locName(loc) {
  const base = loc.replace(/\s*\d[\d\s-]*$/, '').trim().toLowerCase();
  for (const name of Object.keys(buildings)) {
    const n = name.toLowerCase();
    if (n === base || (base.length > 4 && (n.includes(base) || base.includes(n)))) return name;
  }
  return '';
}

function matchEvent(ev) {
  const loc = ev.LOCATION || '';
  const bldg = locBldg(loc);
  if (bldg && byBldg[bldg]) return { bldg, name: byBldg[bldg], how: 'number' };
  const nm = locName(loc);
  if (nm) return { bldg: buildings[nm].bldg, name: nm, how: 'name' };
  if (bldg) return { bldg, name: '', how: 'number-no-building' }; // number known, no map building
  return { bldg: '', name: '', how: 'unmatched' };
}

function loadSchedule(text) {
  scheduleEvents = [];
  unmatched.length = 0;
  for (const ev of parseICS(text)) {
    if (!ev.LOCATION || !ev.SUMMARY) continue;        // skip non-class events (e.g. DST markers)
    const startMin = dtStartMinutes(ev.DTSTART || '');
    if (startMin == null) continue;
    const m = matchEvent(ev);
    const rec = {
      summary: (ev.SUMMARY || '').replace(/^.*?:/, '').trim() || ev.SUMMARY,
      desc: ev.DESCRIPTION || '',
      startMin, startStr: dtStartHHMM(ev.DTSTART || ''),
      days: rruleDays(ev.RRULE), loc: ev.LOCATION,
      bldg: m.bldg, name: m.name, how: m.how
    };
    scheduleEvents.push(rec);
    if (!rec.name) unmatched.push(rec);
  }
  applySchedule();
  renderUnmatched();
}

// Build the ordered stop list from the schedule for the selected day.
// Ordered by start time ascending — no loop back to the first class.
function applySchedule() {
  const day = document.getElementById('day').value;   // '' = all days
  let evs = scheduleEvents.filter(e => e.name);        // only matched to a building
  if (day) evs = evs.filter(e => e.days.has(day));
  evs = evs.slice().sort((a, b) => a.startMin - b.startMin);

  stops.length = 0;
  for (const e of evs) if (!stops.includes(e.name)) stops.push(e.name); // dedupe consecutive same-building
  render();

  const label = document.getElementById('schedInfo');
  const matched = scheduleEvents.filter(e => e.name).length;
  label.textContent = scheduleEvents.length
    ? `${scheduleEvents.length} classes, ${matched} matched${unmatched.length ? `, ${unmatched.length} unmatched` : ''}`
    : '';
}

// ---- manual number assignment for unmatched events ----
function renderUnmatched() {
  const box = document.getElementById('unmatched');
  box.innerHTML = '';
  if (!unmatched.length) return;
  const h = document.createElement('h4'); h.textContent = 'Unmatched — assign #'; box.appendChild(h);
  unmatched.forEach((ev) => {
    const row = document.createElement('div'); row.className = 'urow';
    const span = document.createElement('span');
    span.textContent = `${ev.summary} — ${ev.loc}`;
    const inp = document.createElement('input');
    inp.placeholder = '# e.g. 180'; inp.className = 'unum';
    inp.onchange = () => {
      const b = inp.value.trim().replace(/\D/g, '');
      if (b && byBldg[b]) { ev.bldg = b; ev.name = byBldg[b]; relocateDone(ev); }
      else inp.value = '';   // no building with that number
    };
    row.append(span, inp);
    box.appendChild(row);
  });
}
function relocateDone(ev) {
  const i = unmatched.indexOf(ev);
  if (i >= 0) unmatched.splice(i, 1);
  applySchedule();
  renderUnmatched();
}

// ---- upload wiring ----
document.getElementById('ics').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  file.text().then(loadSchedule);
});
document.getElementById('day').addEventListener('change', applySchedule);
document.getElementById('theme').addEventListener('change', e => applyTheme(e.target.value));
document.getElementById('basemap').addEventListener('change', e => setBasemap(e.target.value));
document.getElementById('toggle3d').addEventListener('change', e => apply3D(e.target.checked));

// ---- tab switching ----
document.querySelectorAll('.tab').forEach(btn => {
  btn.addEventListener('click', () => {
    const name = btn.dataset.tab;
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t === btn));
    document.querySelectorAll('.pane').forEach(p => p.classList.toggle('active', p.dataset.pane === name));
  });
});
