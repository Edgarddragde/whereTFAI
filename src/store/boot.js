import { computed, watch } from 'vue';
import { S, campus, mv, campusId, ui, setCampus, setMapView } from './state.js';
import { sheet, measureSheet, setSnap, sheetHeight, halfHeight } from './sheet.js';
import { toast } from './toast.js';
import { currentEvents, eventState, shortClock } from './display.js';
import { openPlace, openEvent, closeOverlay, placeEvents, stopCoord } from './navigation.js';
import { loadSavedSchedule } from './schedule.js';
import { loadCampus } from '../lib/campus.js';
import { createMapView } from '../lib/mapview.js';
import { CATEGORIES } from '../lib/categories.js';
import { fmtClock } from '../lib/geo.js';

export async function boot(container) {
  try {
    await start(container);
  } catch (err) {
    console.error(err);
    S.status = 'failed';
  }
}

async function start(container) {
  setCampus(await loadCampus(campusId));
  const man = campus.manifest;
  document.title = `${man.name} Map`;
  document.documentElement.style.setProperty('--accent', man.accent || '#1f6f4a');

  setMapView(await createMapView({
    container, campus,
    terrain: S.terrain,
    onSelect: place => openPlace(place),
    onDeselect: () => { if (S.view === 'place') closeOverlay(); else if (sheet.snap === 'full') setSnap('half'); }
  }));
  if (import.meta.env.DEV) window.mv = mv;
  S.status = 'ready';
  window.dispatchEvent(new Event('campus-ready'));

  syncSheet();
  syncMarkers();
  syncRoute();
  loadSavedSchedule();
  campus.loadRooms().then(placeEvents);
  const linked = campus.byId.get(decodeURIComponent(location.hash.replace(/^#p=/, '')));
  if (linked) openPlace(linked);
  else mv.home();
}

function syncSheet() {
  watch(() => [sheet.snap, sheet.heights], () => {
    mv.setBottomPadding(sheet.snap === 'full' ? halfHeight() : sheetHeight());
    if (sheet.snap !== 'full' && S.view === 'search' && document.activeElement === ui.searchEl) ui.searchEl.blur();
  }, { immediate: true });
}

function eventMarkers(events) {
  const spots = new Map();
  const items = events.map(e => {
    const key = e.coord.map(v => v.toFixed(5)).join(',');
    const list = spots.get(key) || [];
    spots.set(key, list);
    list.push(e);
    return { e, key, i: list.length - 1 };
  });
  return items.map(({ e, key, i }) => {
    const n = spots.get(key).length;
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    const r = n > 1 ? 14 + n * 2 : 0;
    return {
      coord: e.coord, offset: [Math.cos(a) * r, Math.sin(a) * r], className: eventState(e) === 'live' ? 'event live' : 'event',
      html: shortClock(e.startMin), label: `${fmtClock(e.startMin)} ${e.title}`, onClick: () => openEvent(e)
    };
  });
}

const markers = computed(() => {
  if (S.status !== 'ready') return [];
  if (S.view === 'place' && S.place) {
    return eventMarkers(currentEvents().filter(e => e.place === S.place && e.coord && (S.floor == null || e.roomAt?.page === S.floor)));
  }
  if (S.cat) {
    const cat = CATEGORIES[S.cat];
    const list = campus.pois.filter(p => p.cat === S.cat).concat(campus.places.filter(p => p.cats?.includes(S.cat)));
    return list.map(p => ({ coord: p.center, html: cat.icon, color: cat.color, label: p.name, onClick: () => openPlace(p) }));
  }
  if (S.tab === 'events' && S.view === 'events') return eventMarkers(currentEvents().filter(e => e.place && e.coord));
  return [];
});

function routeStops() {
  const groups = new Map();
  for (const p of S.stops) {
    if (p.id === 'me') continue;
    const key = (p.place || p).id;
    groups.set(key, [...(groups.get(key) || []), p]);
  }
  return S.stops.map((p, i) => {
    if (p.id === 'me') return null;
    const group = groups.get((p.place || p).id);
    const n = group.length, k = group.indexOf(p);
    const a = (k / n) * Math.PI * 2 - Math.PI / 2;
    const r = n > 1 ? 16 : 0;
    return { coord: stopCoord(p), label: String.fromCharCode(65 + i), offset: [Math.cos(a) * r, Math.sin(a) * r] };
  }).filter(Boolean);
}

function syncRoute() {
  watch(() => [S.view, S.pick, S.legs, S.stops.length], () => {
    const show = S.view === 'route' || S.pick;
    mv.setRoute(show ? S.legs.filter(l => l?.coords.length).map(l => l.coords) : [], show ? routeStops() : []);
  }, { immediate: true });
}

function syncMarkers() {
  const key = list => list.map(m => `${m.label}|${m.className || ''}|${m.coord}|${m.offset || ''}`).join(';');
  watch(() => key(markers.value), () => mv.setMarkers(markers.value), { immediate: true });
}

setInterval(() => { S.now = Date.now(); }, 30000);
window.addEventListener('offline', () => toast('You are offline. The map and directions still work.'));
window.addEventListener('resize', () => { measureSheet(); setSnap(sheet.snap, false); });
measureSheet();

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).then(reg => {
    navigator.serviceWorker.addEventListener('message', e => {
      if (e.data?.type === 'warmed') document.documentElement.dataset.offline = 'ready';
    });
    const send = () => reg.active.postMessage({
      type: 'warm',
      urls: performance.getEntriesByType('resource').map(r => r.name).concat(location.href.split('#')[0], campus?.fileUrls || []),
      bounds: campus?.manifest.bounds
    });
    if (campus) send(); else window.addEventListener('campus-ready', send, { once: true });
  }).catch(() => {});
}

