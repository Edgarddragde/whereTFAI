import { markRaw } from 'vue';
import { S, ME, MIN_WALLS, campus, mv, ui, coordOf } from './state.js';
import { setSnap } from './sheet.js';
import { toast } from './toast.js';
import { isLink } from './display.js';

export function go(view, snap) {
  S.view = view;
  if (snap) setSnap(snap);
}

export function focusSearch() { ui.searchEl?.focus(); }

export function clearSearch() {
  S.query = '';
  ui.searchEl?.blur();
}

export function roomOnMap(place, room) {
  const at = room ? campus.roomPoint(place, room) : null;
  return at && (campus.facility(place).levels.find(l => l.page === at.page).walls || 0) >= MIN_WALLS ? at : null;
}

export function placeEvents() {
  for (const e of campus.events) {
    if (!e.place) continue;
    e.roomAt = roomOnMap(e.place, e.room);
    e.coord = e.roomAt?.coord || e.place.center;
  }
  S.rev++;
}

function leavePlace() {
  S.place = null;
  S.floor = null;
  S.room = null;
  S.card = null;
  mv.select(null);
  mv.setIndoor(null);
}

const setHash = place => history.replaceState(null, '', `${location.pathname}${location.search}${place ? `#p=${encodeURIComponent(place.id)}` : ''}`);

export function openPlace(place, { fly = true } = {}) {
  if (S.place !== place) mv.setIndoor(null);
  S.floor = null;
  S.room = null;
  S.card = null;
  S.place = place;
  S.pick = false;
  clearSearch();
  mv.select(place);
  if (fly) mv.focus(place.center);
  setHash(place);
  go('place', 'half');
}

export function pickPlace(place) {
  if (S.pick) addStop(place);
  else openPlace(place);
}

export function closeOverlay() {
  leavePlace();
  S.pick = false;
  setHash(null);
  if (S.cat) go('category', 'half');
  else if (S.stops.length && S.view === 'place') go('route', 'half');
  else go(S.tab, 'half');
}

export function closeSheet() {
  if (S.view === 'category') clearCategory();
  else if (S.view === 'route') go(S.tab, 'half');
  else { S.query = ''; closeOverlay(); }
}

export function setTab(tab) {
  S.tab = tab;
  leavePlace();
  S.pick = false;
  clearSearch();
  S.cat = null;
  go(tab, 'half');
}

export function clearCategory() {
  S.cat = null;
  go(S.tab, 'half');
}

export function toggleCategory(cat) {
  if (S.cat === cat) return clearCategory();
  S.cat = cat;
  leavePlace();
  go('category', 'half');
  mv.home();
}

export async function showFloor(page, { fit = true } = {}) {
  const place = S.place;
  const levels = await campus.indoor(place);
  S.rev++;
  if (S.place !== place) return;
  const level = levels?.find(l => l.page === page);
  if (!level) {
    S.floor = null;
    mv.setIndoor(null);
    toast('No room layout is available for this building.');
    return;
  }
  S.floor = page;
  const pinned = S.room && level.rooms.find(r => r.n === S.room);
  mv.setIndoor({
    ids: place.featureIds, lines: level.lines, rooms: level.rooms, highlight: S.room,
    pin: pinned ? { coord: pinned.coord, label: `Room ${pinned.n}` } : null
  });
  if (fit && level.lines.length) {
    if (pinned) mv.focus(pinned.coord, 19.3);
    else mv.showFloor(level.lines.flat());
  }
}

export function hideFloor() {
  S.floor = null;
  S.room = null;
  mv.setIndoor(null);
  mv.focus(S.place.center);
}

export function openEvent(e) {
  if (!e.place) { if (isLink(e.link)) window.open(e.link, '_blank', 'noopener'); return; }
  openRoom(e.place, e.roomAt, e);
}

export function openClass(c) {
  if (!c.place) return;
  const at = roomOnMap(c.place, c.room);
  openRoom(c.place, at, markRaw({
    title: `${c.code}${c.title ? ` · ${c.title}` : ''}`, startMin: c.startMin, room: c.room, roomAt: at, link: ''
  }));
}

function openRoom(place, at, card) {
  openPlace(place, { fly: !at });
  S.card = card;
  if (at) { S.room = at.n; showFloor(at.page); }
}

export function updateRoute({ fit = true } = {}) {
  S.stops = S.stops.filter(p => p.id !== 'me' || S.me);
  const legs = S.stops.map((p, i) => (i === 0 ? null : campus.graph.route(coordOf(S.stops[i - 1]), coordOf(p))));
  S.legs = legs;
  const lines = legs.filter(Boolean).map(l => l.coords);
  mv.setRoute(lines, S.stops.map((p, i) => ({ coord: coordOf(p), label: p.id === 'me' ? '' : String.fromCharCode(65 + i) })).filter(s => s.label));
  if (fit && S.stops.length) {
    if (lines.length) mv.fit(lines.flat());
    else mv.focus(coordOf(S.stops[0]));
  }
}

export function showRoute() {
  updateRoute();
  go('route', 'half');
}

export function directionsTo(place) {
  leavePlace();
  S.stops = S.me && S.onCampus ? [ME, place] : [place];
  showRoute();
  if (S.stops.length === 1 && S.me && !S.onCampus) toast('You are off campus, so pick a starting building.');
}

export function routeThrough(places) {
  S.stops = places.filter((p, i) => p !== places[i - 1]);
  showRoute();
}

export function addStop(place) {
  if (S.stops.includes(place)) return;
  if (S.stops.length === 1 && S.pick) S.stops.unshift(place);
  else S.stops.push(place);
  S.pick = false;
  leavePlace();
  clearSearch();
  showRoute();
}

export function pickStop() {
  S.pick = true;
  S.query = '';
  go('search', 'full');
  focusSearch();
}

export function startFromMe() {
  S.pick = false;
  clearSearch();
  if (!S.stops.includes(ME)) S.stops.unshift(ME);
  showRoute();
}

export function removeStop(i) {
  S.stops.splice(i, 1);
  updateRoute();
  if (!S.stops.length) closeOverlay();
}

export function reverseRoute() {
  S.stops.reverse();
  updateRoute();
}

export function clearRoute() {
  S.stops = [];
  updateRoute();
  closeOverlay();
}

export function searchFocused() {
  if (S.view !== 'search') go('search', 'full');
  else setSnap('full');
}

export function searchTyped() {
  if (S.view !== 'search') go('search', 'full');
}

export function searchSubmit() {
  const first = campus.search(S.query)[0];
  if (first) pickPlace(first);
}

export async function share(place) {
  const url = location.href;
  try {
    if (navigator.share) await navigator.share({ title: place.name, text: `${place.name} · ${campus.manifest.name}`, url });
    else { await navigator.clipboard.writeText(url); toast('Link copied.'); }
  } catch { }
}
