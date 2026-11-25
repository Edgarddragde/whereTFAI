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

// ---- map ----
const map = new maplibregl.Map({
  container: 'map',
  style: { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#111' } }] },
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

map.on('load', () => {
  map.addSource('campus', { type: 'geojson', data: 'campus.enriched.geojson' });
  map.addLayer({ id: 'buildings', type: 'fill', source: 'campus',
    filter: ['==', ['get', 'kind'], 'building'],
    paint: { 'fill-color': '#38bdf8', 'fill-opacity': 0.5, 'fill-outline-color': '#0ea5e9' } });
  map.addLayer({ id: 'paths', type: 'line', source: 'campus',
    filter: ['==', ['get', 'kind'], 'path'],
    paint: { 'line-color': '#f59e0b', 'line-width': 1.5 } });

  // overlay source for route lines + highlighted stops
  map.addSource('measure', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'measure-line', type: 'line', source: 'measure',
    filter: ['==', '$type', 'LineString'],
    paint: { 'line-color': '#ef4444', 'line-width': 3 } });
  map.addLayer({ id: 'measure-pt', type: 'circle', source: 'measure',
    filter: ['==', '$type', 'Point'],
    paint: { 'circle-radius': 6, 'circle-color': '#22c55e', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });

  // Build index, boundary and graph from the RAW geojson (not querySourceFeatures,
  // which returns tile-clipped/fragmented geometry and breaks routing).
  fetch('campus.enriched.geojson').then(r => r.json()).then(data => {
    const allPts = [];
    const pathFeats = [];
    const b = new maplibregl.LngLatBounds();
    for (const f of data.features) {
      const g = f.geometry;
      if (!g) continue;
      if (g.type === 'Polygon') {
        for (const p of g.coordinates.flat()) { allPts.push(p); b.extend(p); }
        const name = (f.properties.name || '').trim();
        if (f.properties.kind === 'building' && name && !buildings[name]) {
          const bldg = (f.properties.bldg || '').trim();
          buildings[name] = { center: centroid(g.coordinates), bldg };
          if (bldg && !byBldg[bldg]) byBldg[bldg] = name;
        }
      } else if (g.type === 'LineString') {
        for (const p of g.coordinates) { allPts.push(p); b.extend(p); }
        if (f.properties.kind === 'path') pathFeats.push(f);
      }
    }
    campusHull = convexHull(allPts);
    buildGraph(pathFeats);
    if (!b.isEmpty()) map.fitBounds(b, { padding: 20 });
    setStatus(`${Object.keys(buildings).length} buildings, ${graph.size} path nodes loaded.`);
  });
});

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

  // stop markers + real routes between consecutive stops
  for (let i = 0; i < stops.length; i++) {
    const c = buildings[stops[i]].center;
    features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: c } });
    if (i > 0) {
      const prev = buildings[stops[i - 1]].center;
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
      const r = route(myLocation, buildings[stops[0]].center);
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
