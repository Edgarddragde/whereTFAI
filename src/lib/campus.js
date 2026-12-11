import { centroid, ringArea, pointInRing, haversine } from './geo.js';
import { buildGraph } from './graph.js';
import { CATEGORIES } from './categories.js';

const getJSON = url => fetch(url).then(r => {
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
});

const SPORT_NAMES = {
  basketball: 'Basketball court',
  beachvolleyball: 'Volleyball court',
  volleyball: 'Volleyball court',
  tennis: 'Tennis court'
};

const norm = s => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();

export async function loadCampus(id) {
  const base = `${import.meta.env.BASE_URL}campuses/${id}/`;
  const manifest = await getJSON(`${base}campus.json`);
  const files = manifest.files;
  const [geo, poiList, eventFile, grounds, roads] = await Promise.all([
    getJSON(base + files.map),
    files.pois ? getJSON(base + files.pois).catch(() => []) : [],
    files.events ? getJSON(base + files.events).catch(() => null) : null,
    files.grounds ? getJSON(base + files.grounds).catch(() => null) : null,
    files.roads ? getJSON(base + files.roads).catch(() => null) : null
  ]);

  const paths = [], entrances = new Map(), buildingFeatures = [];
  for (const f of geo.features) {
    const k = f.properties.kind;
    if (k === 'path') paths.push(f);
    else if (k === 'building') buildingFeatures.push(f);
    else if (k === 'entrance') {
      const list = entrances.get(f.properties.bldg_id) || [];
      list.push({ coord: f.geometry.coordinates, main: f.properties.etype === 'main' });
      entrances.set(f.properties.bldg_id, list);
    }
  }
  const roadData = roads || { type: 'FeatureCollection', features: [] };
  const pathIds = new Set(paths.map(f => `w${f.properties.id}`));
  const streets = roadData.features.filter(f => !pathIds.has(String(f.properties.id).split('-')[0]));
  const graph = buildGraph([...paths, ...streets]);

  const places = [];
  const byId = new Map();
  const byFeature = new Map();
  const byName = new Map();
  for (const f of buildingFeatures) {
    const p = f.properties;
    const name = (p.name || '').trim();
    if (!name) continue;
    const ring = f.geometry.coordinates[0];
    const area = ringArea(ring);
    const key = `${norm(name)}|${p.number || ''}`;
    let place = byName.get(key);
    if (!place) {
      place = {
        id: `b${p.id}`, kind: 'building', name, bldg: p.bldg || '', number: p.number || '',
        center: centroid(ring), ring, area, h: p.h || 8,
        featureIds: [], rings: [], entrances: [], search: norm(name)
      };
      byName.set(key, place);
      places.push(place);
      byId.set(place.id, place);
    } else if (area > place.area) {
      Object.assign(place, { center: centroid(ring), ring, area, h: p.h || 8 });
    }
    place.featureIds.push(p.id);
    place.rings.push(ring);
    if (entrances.has(p.id)) place.entrances.push(...entrances.get(p.id));
    byFeature.set(p.id, place);
  }

  const groundsData = grounds || { type: 'FeatureCollection', features: [] };
  const byGround = new Map();
  for (const f of groundsData.features) {
    const p = f.properties;
    const name = (p.name || '').replace(/^\d{1,3}[A-Z]?\s*-\s*/, '').trim() || (p.kind === 'court' ? SPORT_NAMES[p.sport] : '');
    if (!name || f.geometry.type.includes('Line')) continue;
    const ring = f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates[0][0];
    const place = { id: `g${p.id}`, kind: 'ground', ground: p.kind, sport: p.sport || '', name, center: centroid(ring), groundId: p.id, search: norm(`${name} ${p.kind} ${p.sport || ''}`) };
    places.push(place);
    byId.set(place.id, place);
    byGround.set(p.id, place);
  }

  const byBldg = new Map();
  for (const pl of places) {
    if (!pl.bldg) continue;
    const cur = byBldg.get(pl.bldg);
    const isMain = pl.number.endsWith('-0');
    if (!cur || (isMain && !cur.number.endsWith('-0')) || (isMain === cur.number.endsWith('-0') && pl.area > cur.area)) {
      byBldg.set(pl.bldg, pl);
    }
  }

  const pois = [];
  for (const p of poiList) {
    const cat = CATEGORIES[p.cat];
    if (!cat) continue;
    const center = [p.lon, p.lat];
    const host = places.find(b => b.ring && pointInRing(center, b.ring));
    const place = {
      id: `p${p.id}`, kind: 'poi', cat: p.cat, name: p.name || cat.one, unnamed: !p.name,
      center, tags: p.tags || {}, host, search: norm(`${p.name} ${cat.label} ${p.tags?.operator || ''}`)
    };
    if (host && norm(host.name) === norm(p.name)) { host.cats = [...(host.cats || []), p.cat]; host.tags = { ...p.tags, ...host.tags }; continue; }
    pois.push(place);
    byId.set(place.id, place);
  }

  const aliases = new Map(Object.entries(manifest.aliases || {}).map(([k, v]) => [norm(k), String(v)]));

  function findByName(raw) {
    const q = norm(raw);
    if (!q) return null;
    if (aliases.has(q) && byBldg.has(aliases.get(q))) return byBldg.get(aliases.get(q));
    let hit = places.find(p => p.search === q);
    if (hit) return hit;
    if (q.length > 4) {
      hit = places.filter(p => p.search.includes(q))
        .sort((a, b) => b.number?.endsWith('-0') - a.number?.endsWith('-0') || a.search.length - b.search.length)[0];
      if (hit) return hit;
      hit = places.filter(p => p.search.length >= 10 && q.includes(p.search))
        .sort((a, b) => b.search.length - a.search.length)[0];
      if (hit) return hit;
    }
    hit = places.filter(p => p.kind === 'ground' && norm(p.name).length > 4 && q.includes(norm(p.name)))
      .sort((a, b) => b.name.length - a.name.length)[0];
    if (hit) return hit;
    for (const [alias, num] of aliases) if (q.includes(alias) && byBldg.has(num)) return byBldg.get(num);
    return null;
  }

  function findByLocation(loc) {
    const m = String(loc || '').match(/\b(\d{1,3})[A-Z]?\s*-\s*\d+/);
    if (m && byBldg.has(String(+m[1]))) return byBldg.get(String(+m[1]));
    return findByName(String(loc || '').replace(/\s*\d[\d\sA-Z-]*$/, ''));
  }

  function target(place) {
    if (place.target) return place.target;
    let t = place.center;
    if (place.kind === 'building') {
      if (place.entrances.length) {
        const pool = place.entrances.filter(e => e.main);
        t = (pool.length ? pool : place.entrances)
          .slice().sort((a, b) => haversine(a.coord, place.center) - haversine(b.coord, place.center))[0].coord;
      } else if (graph.connected) {
        let bd = Infinity;
        for (const v of place.ring) {
          const d = haversine(v, graph.coordOf(graph.nearest(v)));
          if (d < bd) { bd = d; t = v; }
        }
      }
    } else if (place.host) {
      t = target(place.host);
    }
    place.target = t;
    return t;
  }

  function search(query, limit = 30) {
    const q = norm(query);
    if (!q) return [];
    const num = q.match(/^(?:bldg|building|#)?\s*(\d{1,3})[a-z]?$/)?.[1];
    const scored = [];
    for (const p of [...places, ...pois]) {
      let s = 0;
      if (num && p.bldg === String(+num)) s = p.number.endsWith('-0') ? 100 : 90;
      else if (p.search.startsWith(q)) s = 80;
      else if (p.search.includes(` ${q}`)) s = 60;
      else if (p.search.includes(q)) s = 40;
      else if (q.split(' ').every(t => p.search.includes(t))) s = 30;
      if (!s) continue;
      if (p.kind === 'poi') s -= p.unnamed ? 25 : 5;
      scored.push([s, p]);
    }
    for (const [alias, n] of aliases) {
      if (alias.startsWith(q) && byBldg.has(n) && !scored.some(([, p]) => p === byBldg.get(n))) scored.push([70, byBldg.get(n)]);
    }
    return scored.sort((a, b) => b[0] - a[0] || a[1].name.localeCompare(b[1].name)).slice(0, limit).map(x => x[1]);
  }

  function findByNumberText(text) {
    const m = String(text || '').match(/\b(?:bldg|building|bld)\.?\s*(\d{1,3})\s*-?\s*([a-z])?\b/i);
    if (!m) return null;
    if (!m[2]) return byBldg.get(String(+m[1])) || null;
    const number = `${m[1].padStart(3, '0')}-${m[2].toUpperCase()}`;
    return places.find(p => p.number === number) || null;
  }

  function eventPlace(e) {
    if (e.online) return null;
    const named = findByName(e.building_name);
    const numbered = e.bldg ? byBldg.get(String(+e.bldg)) : findByNumberText(e.building_name);
    if (numbered && named?.bldg !== numbered.bldg) return numbered;
    return named || numbered || null;
  }

  const events = (eventFile?.events || []).map((e, i) => {
    const place = eventPlace(e);
    const [h, m] = (e.start || '0:0').split(':').map(Number);
    const startMin = h * 60 + m;
    const [eh, em] = (e.end || '').split(':').map(Number);
    const endMin = Number.isFinite(eh) ? eh * 60 + (em || 0) : startMin + 60;
    return { ...e, id: i, startMin, endMin: Math.max(endMin, startMin + 1), place };
  });

  let facilities = {};
  const loadRooms = async () => {
    if (!files.rooms) return;
    facilities = (await getJSON(base + files.rooms).catch(() => ({}))).buildings || {};
  };

  function facility(place) {
    if (place?.kind !== 'building' || !place.number) return null;
    const own = facilities[place.number];
    const mainNumber = `${place.number.slice(0, 3)}-0`;
    const shared = places.some(p => p.number === mainNumber) ? null : facilities[mainNumber];
    if (!own && !shared) return null;
    const useOwn = own?.levels?.length;
    return { ...shared, ...own, code: useOwn || !shared ? place.number : mainNumber, levels: useOwn ? own.levels : shared?.levels || [] };
  }

  const roomKey = room => String(room || '').toUpperCase().replace(/^0+(?=\w)/, '');
  const project = (t, u, v) => [t[0] * u + t[1] * v + t[2], t[3] * u + t[4] * v + t[5]];

  function roomPoint(place, room) {
    const n = roomKey(room);
    if (!n) return null;
    for (const l of facility(place)?.levels || []) {
      if (!l.t) continue;
      const r = l.rooms.find(x => x.n === n && x.x != null);
      if (r) return { coord: project(l.t, r.x, r.y), page: l.page, label: l.label, n };
    }
    return null;
  }

  function buildLevel(l, seg, place) {
    const lines = [];
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (let i = 0; i + 3 < seg.length; i += 4) {
      const a = project(l.t, seg[i] / 1e4, seg[i + 1] / 1e4);
      const b = project(l.t, seg[i + 2] / 1e4, seg[i + 3] / 1e4);
      lines.push([a, b]);
      w = Math.min(w, a[0], b[0]); e = Math.max(e, a[0], b[0]);
      s = Math.min(s, a[1], b[1]); n = Math.max(n, a[1], b[1]);
    }
    const pad = 0.00003;
    const rooms = l.rooms.filter(r => r.x != null)
      .map(r => ({ n: r.n, kind: r.kind || '', coord: project(l.t, r.x, r.y) }))
      .filter(r => r.coord[0] > w - pad && r.coord[0] < e + pad && r.coord[1] > s - pad && r.coord[1] < n + pad)
      .filter(r => place.rings.some(ring => pointInRing(r.coord, ring)));
    return { page: l.page, label: l.label, unsure: !!l.unsure, lines, rooms };
  }

  const indoorCache = new Map();
  async function indoor(place) {
    const fac = facility(place);
    const levels = fac?.levels.filter(l => l.t && l.walls) || [];
    if (!levels.length || !manifest.indoor) return null;
    if (!indoorCache.has(place.id)) {
      const raw = await getJSON(`${base}${manifest.indoor}${fac.code}.json`).catch(() => null);
      const built = raw ? levels.map(l => buildLevel(l, raw.levels[l.page] || [], place)) : null;
      const ends = built ? built.flatMap(l => l.lines.filter((_, i) => i % 5 === 0).map(s => s[0])) : [];
      const inside = ends.filter(c => place.rings.some(ring => pointInRing(c, ring))).length;
      const belongs = ends.length && inside / ends.length > 0.3;
      if (!belongs) place.noIndoor = true;
      indoorCache.set(place.id, belongs ? built : null);
    }
    return indoorCache.get(place.id);
  }

  function floorOf(place, room) {
    const n = roomKey(room);
    if (!n) return '';
    const level = facility(place)?.levels.find(l => l.rooms.some(r => r.n === n));
    if (level) return level.label;
    const m = n.match(/^[SEC]?(B|M)?(\d)\d{2}[A-Z]{0,2}$/);
    if (!m) return '';
    return m[1] === 'B' ? 'Basement' : m[1] === 'M' ? `Mezzanine above floor ${m[2]}` : `Floor ${m[2]}`;
  }

  return {
    loadRooms, facility, floorOf, roomPoint, indoor,
    fileUrls: Object.values(files).map(f => new URL(base + f, location.href).href),
    id, manifest, geo, graph, grounds: groundsData, roads: roadData, byGround, places, pois, events, eventsDate: eventFile?.date || null,
    byId, byFeature, byBldg, findByName, findByLocation, target, search,
    sampleScheduleUrl: files.sampleSchedule ? base + files.sampleSchedule : null,
    poisIn: place => pois.filter(p => p.host === place),
    eventsAt: place => events.filter(e => e.place === place)
  };
}
