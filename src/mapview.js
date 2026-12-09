import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { CATEGORIES } from './categories.js';

const BASEMAPS = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark'
};
const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';

const PALETTE = {
  light: { bg: '#eef0ec', named: '#d8cfbf', other: '#e7e3da', path: '#b9b3a6', label: '#3b3a36', halo: '#ffffff', route: '#1a73e8', routeCase: '#ffffff' },
  dark:  { bg: '#14171c', named: '#465368', other: '#2c3441', path: '#566070', label: '#e6e9ee', halo: '#12151a', route: '#5aa2ff', routeCase: '#0d1117' }
};

const EMPTY = { type: 'FeatureCollection', features: [] };

export async function createMapView({ container, campus, onSelect, onDeselect }) {
  const man = campus.manifest;
  const accent = man.accent || '#1f6f4a';
  let theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  let routeData = EMPTY;
  let selected = null;

  const labelData = {
    type: 'FeatureCollection',
    features: campus.places.map(p => ({
      type: 'Feature',
      properties: { name: p.name, rank: -p.area },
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
        labels: { type: 'geojson', data: labelData },
        route: { type: 'geojson', data: routeData }
      },
      layers: [
        ...base.layers,
        {
          id: 'campus-paths', type: 'line', source: 'campus', minzoom: 15,
          filter: ['all', ['==', ['get', 'kind'], 'path'], ['!=', ['get', 'highway'], 'service']],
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
          filter: ['==', ['get', 'kind'], 'building'],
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
    minZoom: 13, maxZoom: 20, maxPitch: 70,
    maxBounds: [[w - 0.03, s - 0.02], [e + 0.03, n + 0.02]],
    attributionControl: false
  });
  map.addControl(new maplibregl.AttributionControl({ compact: true }), 'top-right');
  map.touchZoomRotate.enableRotation();
  map.touchPitch.enable();

  await new Promise(res => map.once('load', res));

  const setState = (place, on) => {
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
      .map(f => campus.byFeature.get(f.id)).find(Boolean);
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
      return new maplibregl.Marker({ element: el }).setLngLat(it.coord).addTo(map);
    });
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
      return new maplibregl.Marker({ element: el }).setLngLat(st.coord).addTo(map);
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
    map, select, setMarkers, setRoute, setUser, focus, fit, home, toggle3D,
    setBottomPadding: px => { padBottom = px; }
  };
}
