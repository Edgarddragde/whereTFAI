import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { CATEGORIES } from './categories.js';

const BASEMAPS = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark'
};
const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
const DEM_TILES = ['campusdem://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'];

let demBand = null;
maplibregl.addProtocol('campusdem', async (params, abort) => {
  const res = await fetch(params.url.replace('campusdem://', 'https://'), { signal: abort.signal });
  if (!res.ok) throw new Error(`DEM ${res.status}`);
  const bitmap = await createImageBitmap(await res.blob());
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  if (demBand) {
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const px = img.data;
    const { base, top, factor } = demBand;
    for (let i = 0; i < px.length; i += 4) {
      const h = px[i] * 256 + px[i + 1] + px[i + 2] / 256 - 32768;
      const v = h + (factor - 1) * Math.min(Math.max(h - base, 0), top - base) + 32768;
      px[i] = Math.floor(v / 256);
      px[i + 1] = Math.floor(v) % 256;
      px[i + 2] = Math.round((v - Math.floor(v)) * 256) % 256;
    }
    ctx.putImageData(img, 0, 0);
  }
  return { data: await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer() };
});
const TERRAIN = { source: 'dem', exaggeration: 1 };
const GREEN = ['lawn', 'field'];

const PALETTE = {
  light: { bg: '#eef0ec', named: '#d8cfbf', other: '#e7e3da', path: '#b9b3a6', label: '#3b3a36', halo: '#ffffff', route: '#1a73e8', routeCase: '#ffffff', floor: '#fbfaf7', wall: '#4a4741',
    lawn: '#b7dca0', field: '#9fd18a', court: '#e6d3ad', stadium: '#e4ded2', track: '#d4aa80', water: '#a6d0f2', pool: '#7fc2f0', groundEdge: '#ffffff',
    green: '#3f9b4a' },
  dark:  { bg: '#14171c', named: '#465368', other: '#2c3441', path: '#566070', label: '#e6e9ee', halo: '#12151a', route: '#5aa2ff', routeCase: '#0d1117', floor: '#222834', wall: '#c9d1dc',
    lawn: '#2e5732', field: '#336a3a', court: '#6e5d43', stadium: '#3a3832', track: '#7d5e40', water: '#234f75', pool: '#2b6aa0', groundEdge: '#14171c',
    green: '#5cc26a' }
};

const EMPTY = { type: 'FeatureCollection', features: [] };

export async function createMapView({ container, campus, onSelect, onDeselect, terrain = false }) {
  let terrainOn = terrain;
  demBand = campus.manifest.terrain || null;
  const man = campus.manifest;
  const accent = man.accent || '#1f6f4a';
  let theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  let routeData = EMPTY;
  let selected = null;
  let indoorState = { ids: [], walls: EMPTY, rooms: EMPTY };
  const buildingFilter = () => ['all', ['==', ['get', 'kind'], 'building'], ['!', ['in', ['get', 'id'], ['literal', indoorState.ids]]]];
  const openFilter = () => ['in', ['get', 'id'], ['literal', indoorState.ids]];

  const labelData = {
    type: 'FeatureCollection',
    features: campus.places.map(p => ({
      type: 'Feature',
      properties: { name: p.name, rank: p.kind === 'ground' ? 1 : -p.area },
      geometry: { type: 'Point', coordinates: p.center }
    }))
  };

  async function buildStyle() {
    const c = PALETTE[theme];
    let base;
    try {
      const r = await fetch(BASEMAPS[theme]);
      if (!r.ok) throw new Error(r.status);
      base = await r.json();
      base.layers = base.layers.filter(l => l.type !== 'fill-extrusion');
    } catch {
      base = { version: 8, glyphs: GLYPHS, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': c.bg } }] };
    }
    const font = ['Noto Sans Regular'];
    return {
      ...base,
      sources: {
        ...base.sources,
        campus: { type: 'geojson', data: campus.geo, promoteId: 'id', attribution: '© OpenStreetMap contributors' },
        grounds: { type: 'geojson', data: campus.grounds, promoteId: 'id' },
        roads: { type: 'geojson', data: campus.roads },
        dem: { type: 'raster-dem', tiles: DEM_TILES, encoding: 'terrarium', tileSize: 256, maxzoom: 15, attribution: 'Terrain: AWS Terrain Tiles' },
        'dem-shade': { type: 'raster-dem', tiles: DEM_TILES, encoding: 'terrarium', tileSize: 256, maxzoom: 15 },
        labels: { type: 'geojson', data: labelData },
        route: { type: 'geojson', data: routeData },
        'indoor-walls': { type: 'geojson', data: indoorState.walls },
        'indoor-rooms': { type: 'geojson', data: indoorState.rooms }
      },
      ...(terrainOn ? { terrain: TERRAIN } : {}),
      sky: {
        'sky-color': theme === 'dark' ? '#0d1117' : '#cfe3f5',
        'horizon-color': theme === 'dark' ? '#1b2230' : '#eef3f7',
        'fog-color': theme === 'dark' ? '#14171c' : '#eef0ec',
        'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.5, 'fog-ground-blend': 0.6
      },
      layers: [
        ...base.layers,
        {
          id: 'hillshade', type: 'hillshade', source: 'dem-shade',
          layout: { visibility: terrainOn ? 'visible' : 'none' },
          paint: {
            'hillshade-exaggeration': 0.35,
            'hillshade-shadow-color': theme === 'dark' ? '#000000' : '#5a5a5a',
            'hillshade-highlight-color': theme === 'dark' ? '#3a4250' : '#ffffff',
            'hillshade-accent-color': theme === 'dark' ? '#000000' : '#6b6b6b'
          }
        },
        {
          id: 'grounds-fill', type: 'fill', source: 'grounds',
          filter: ['==', ['geometry-type'], 'Polygon'],
          paint: {
            'fill-color': ['match', ['get', 'kind'], 'lawn', c.lawn, 'field', c.field, 'stadium', c.stadium, 'court', c.court, 'track', c.track, 'water', c.water, 'pool', c.pool, c.lawn],
            'fill-opacity': ['case',
              ['in', ['get', 'kind'], ['literal', GREEN]], ['case', ['boolean', ['feature-state', 'selected'], false], 0.25, 0],
              ['boolean', ['feature-state', 'selected'], false], 1, 0.9]
          }
        },
        {
          id: 'grounds-green-edge', type: 'line', source: 'grounds',
          filter: ['all', ['==', ['geometry-type'], 'Polygon'], ['in', ['get', 'kind'], ['literal', GREEN]]],
          layout: { 'line-join': 'round' },
          paint: { 'line-color': c.green, 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 0.8, 18, 2], 'line-opacity': 0.9 }
        },
        {
          id: 'grounds-edge', type: 'line', source: 'grounds', minzoom: 16,
          filter: ['all', ['==', ['geometry-type'], 'Polygon'], ['in', ['get', 'kind'], ['literal', ['court', 'pool', 'track']]]],
          paint: { 'line-color': c.groundEdge, 'line-width': 0.8, 'line-opacity': 0.7 }
        },
        {
          id: 'grounds-selected', type: 'line', source: 'grounds',
          paint: { 'line-color': accent, 'line-width': ['case', ['boolean', ['feature-state', 'selected'], false], 3, 0] }
        },
        {
          id: 'grounds-track-line', type: 'line', source: 'grounds',
          filter: ['all', ['==', ['geometry-type'], 'LineString'], ['==', ['get', 'kind'], 'track']],
          layout: { 'line-join': 'round' },
          paint: { 'line-color': c.track, 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 15, 2.5, 20, 80] }
        },
        {
          id: 'campus-paths', type: 'line', source: 'campus', minzoom: 15,
          filter: ['all', ['==', ['get', 'kind'], 'path'], ['!=', ['get', 'highway'], 'service']],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': c.path, 'line-width': ['interpolate', ['linear'], ['zoom'], 15, 0.6, 19, 3], 'line-opacity': 0.8 }
        },
        {
          id: 'campus-streets', type: 'line', source: 'roads', minzoom: 15,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': c.path, 'line-width': ['interpolate', ['linear'], ['zoom'], 15, 0.6, 19, 3], 'line-opacity': 0.8 }
        },
        {
          id: 'route-case', type: 'line', source: 'route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': c.routeCase, 'line-width': 9, 'line-opacity': 0.9 }
        },
        {
          id: 'route-line', type: 'line', source: 'route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': c.route, 'line-width': 5 }
        },
        {
          id: 'campus-buildings', type: 'fill-extrusion', source: 'campus',
          filter: buildingFilter(),
          paint: {
            'fill-extrusion-color': ['case',
              ['boolean', ['feature-state', 'selected'], false], accent,
              ['!=', ['get', 'name'], ''], c.named,
              c.other],
            'fill-extrusion-height': ['coalesce', ['get', 'h'], 8],
            'fill-extrusion-base': ['coalesce', ['get', 'min_h'], 0],
            'fill-extrusion-opacity': 0.92,
            'fill-extrusion-vertical-gradient': true
          }
        },
        {
          id: 'indoor-floor', type: 'fill', source: 'campus', filter: openFilter(),
          paint: { 'fill-color': c.floor, 'fill-outline-color': c.wall }
        },
        {
          id: 'indoor-walls', type: 'line', source: 'indoor-walls',
          layout: { 'line-cap': 'round' },
          paint: { 'line-color': c.wall, 'line-width': ['interpolate', ['linear'], ['zoom'], 16, 0.4, 19, 1.4, 21, 3] }
        },
        {
          id: 'indoor-rooms', type: 'symbol', source: 'indoor-rooms', minzoom: 16.8,
          filter: ['==', ['get', 'kind'], ''],
          layout: {
            'text-field': ['get', 'n'], 'text-font': font,
            'text-size': ['interpolate', ['linear'], ['zoom'], 16.8, 7, 20, 13],
            'text-padding': 1, 'symbol-sort-key': ['case', ['get', 'hl'], 0, 1]
          },
          paint: {
            'text-color': ['case', ['get', 'hl'], accent, c.label],
            'text-halo-color': c.halo, 'text-halo-width': 1.2
          }
        },
        {
          id: 'campus-labels', type: 'symbol', source: 'labels', minzoom: 15.2,
          layout: {
            'text-field': ['get', 'name'], 'text-font': font,
            'text-size': ['interpolate', ['linear'], ['zoom'], 15, 10, 18, 13],
            'text-max-width': 7, 'symbol-sort-key': ['get', 'rank'], 'text-padding': 6
          },
          paint: { 'text-color': c.label, 'text-halo-color': c.halo, 'text-halo-width': 1.4 }
        }
      ]
    };
  }

  const [w, s, e, n] = man.bounds;
  const map = new maplibregl.Map({
    container,
    style: await buildStyle(),
    center: man.center, zoom: man.zoom ?? 15.5, pitch: 55, bearing: man.bearing ?? 0,
    minZoom: 13, maxZoom: 20, maxPitch: 80,
    maxBounds: [[w - 0.03, s - 0.02], [e + 0.03, n + 0.02]],
    attributionControl: false
  });
  map.addControl(new maplibregl.AttributionControl({ compact: true }), 'top-right');
  map.touchZoomRotate.enableRotation();
  map.touchPitch.enable();

  await new Promise(res => map.once('load', res));

  const setState = (place, on) => {
    if (place?.kind === 'ground' && map.getSource('grounds')) {
      map.setFeatureState({ source: 'grounds', id: place.groundId }, { selected: on });
      return;
    }
    if (place?.kind !== 'building' || !map.getSource('campus')) return;
    for (const id of place.featureIds) map.setFeatureState({ source: 'campus', id }, { selected: on });
  };
  let pin = null;
  function select(place) {
    setState(selected, false);
    pin?.remove(); pin = null;
    selected = place;
    if (!place) return;
    setState(place, true);
    if (place.kind === 'poi') {
      const el = document.createElement('div');
      el.className = 'pin';
      el.style.setProperty('--c', CATEGORIES[place.cat].color);
      el.textContent = CATEGORIES[place.cat].icon;
      pin = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(place.center).addTo(map);
    }
  }

  map.on('click', ev => {
    const hit = map.queryRenderedFeatures(ev.point, { layers: ['campus-buildings'] })
      .map(f => campus.byFeature.get(f.id)).find(Boolean)
      || map.queryRenderedFeatures(ev.point, { layers: ['grounds-fill'] })
        .map(f => campus.byGround.get(f.properties.id)).find(Boolean);
    if (hit) onSelect(hit); else onDeselect();
  });

  let markers = [];
  function setMarkers(items) {
    for (const m of markers) m.remove();
    markers = items.map(it => {
      const el = document.createElement('button');
      el.className = `mk ${it.className || ''}`;
      if (it.color) el.style.setProperty('--c', it.color);
      el.innerHTML = it.html;
      if (it.label) el.setAttribute('aria-label', it.label);
      el.addEventListener('click', ev => { ev.stopPropagation(); it.onClick?.(); });
      return new maplibregl.Marker({ element: el, offset: it.offset || [0, 0] }).setLngLat(it.coord).addTo(map);
    });
  }

  let roomPin = null;
  function setIndoor(data) {
    roomPin?.remove(); roomPin = null;
    indoorState = data ? {
      ids: data.ids,
      walls: { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: data.lines } },
      rooms: {
        type: 'FeatureCollection',
        features: data.rooms.map(r => ({ type: 'Feature', properties: { n: r.n, kind: r.kind, hl: r.n === data.highlight }, geometry: { type: 'Point', coordinates: r.coord } }))
      }
    } : { ids: [], walls: EMPTY, rooms: EMPTY };
    if (!map.getLayer('campus-buildings')) return;
    map.setFilter('campus-buildings', buildingFilter());
    map.setFilter('indoor-floor', openFilter());
    map.getSource('indoor-walls').setData(indoorState.walls);
    map.getSource('indoor-rooms').setData(indoorState.rooms);
    if (data?.pin) {
      const el = document.createElement('div');
      el.className = 'room-pin';
      el.textContent = data.pin.label;
      roomPin = new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, -4] }).setLngLat(data.pin.coord).addTo(map);
    }
  }

  function showFloor(coords, zoom) {
    const b = new maplibregl.LngLatBounds(coords[0], coords[0]);
    for (const c of coords) b.extend(c);
    map.fitBounds(b, { padding: padding(), maxZoom: zoom || 19.5, pitch: 25, bearing: map.getBearing(), duration: 700 });
  }

  let stopMarkers = [];
  function setRoute(legCoords, stops) {
    routeData = {
      type: 'FeatureCollection',
      features: legCoords.map(c => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: c } }))
    };
    map.getSource('route')?.setData(routeData);
    for (const m of stopMarkers) m.remove();
    stopMarkers = stops.map(st => {
      const el = document.createElement('div');
      el.className = 'stop-mk';
      el.textContent = st.label;
      return new maplibregl.Marker({ element: el, offset: st.offset || [0, 0] }).setLngLat(st.coord).addTo(map);
    });
  }

  let meMarker = null;
  function setUser(coord) {
    if (!coord) { meMarker?.remove(); meMarker = null; return; }
    if (!meMarker) {
      const el = document.createElement('div');
      el.className = 'me-dot';
      meMarker = new maplibregl.Marker({ element: el }).setLngLat(coord).addTo(map);
    } else meMarker.setLngLat(coord);
  }

  let padBottom = 0;
  const padding = () => ({ top: 120, bottom: padBottom + 70, left: 30, right: 30 });
  const offset = () => [0, -(padBottom - 100) / 2];
  function focus(coord, zoom = 17.5) {
    map.easeTo({ center: coord, zoom: Math.max(map.getZoom(), zoom), offset: offset(), duration: 700 });
  }
  function fit(coords) {
    if (!coords.length) return;
    const b = new maplibregl.LngLatBounds(coords[0], coords[0]);
    for (const c of coords) b.extend(c);
    map.fitBounds(b, { padding: padding(), maxZoom: 18, pitch: map.getPitch(), bearing: map.getBearing(), duration: 700 });
  }
  function home() {
    map.easeTo({ center: man.center, zoom: man.zoom ?? 15.5, pitch: 55, bearing: man.bearing ?? 0, offset: offset(), duration: 800 });
  }
  function toggleTerrain() {
    terrainOn = !terrainOn;
    map.setTerrain(terrainOn ? TERRAIN : null);
    map.setLayoutProperty('hillshade', 'visibility', terrainOn ? 'visible' : 'none');
    if (terrainOn && map.getPitch() < 30) map.easeTo({ pitch: 60, duration: 600 });
    return terrainOn;
  }

  function toggle3D() {
    const to3D = map.getPitch() < 10;
    map.easeTo({ pitch: to3D ? 55 : 0, duration: 500 });
    return to3D;
  }

  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', async ev => {
    theme = ev.matches ? 'dark' : 'light';
    map.setStyle(await buildStyle());
    map.once('styledata', () => setState(selected, true));
  });

  return {
    map, select, setMarkers, setRoute, setUser, focus, fit, home, toggle3D, toggleTerrain, setIndoor, showFloor,
    setBottomPadding: px => { padBottom = px; }
  };
}
