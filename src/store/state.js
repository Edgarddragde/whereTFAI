import { reactive, markRaw } from 'vue';

export const params = new URLSearchParams(location.search);
export const campusId = params.get('campus') || 'calpoly';
export const MIN_WALLS = 30;
export const DAY_LABELS = { MO: 'Mon', TU: 'Tue', WE: 'Wed', TH: 'Thu', FR: 'Fri', SA: 'Sat', SU: 'Sun' };
export const DAY_ORDER = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
export const ME = markRaw({ id: 'me', kind: 'me', name: 'My location' });

export let campus = null;
export let mv = null;
export const ui = { searchEl: null };

export function setCampus(c) {
  for (const x of [...c.places, ...c.pois, ...c.events]) markRaw(x);
  campus = markRaw(c);
}
export function setMapView(m) { mv = markRaw(m); }

export const S = reactive({
  status: 'loading',
  tab: 'explore',
  view: 'explore',
  place: null,
  floor: null,
  room: null,
  card: null,
  cat: null,
  query: '',
  pick: false,
  me: null,
  onCampus: false,
  locating: 'off',
  stops: [],
  legs: [],
  classes: [],
  day: null,
  terrain: params.get('terrain') === '1',
  is3D: true,
  now: Date.now(),
  rev: 0
});

export const coordOf = p => (p.id === 'me' ? S.me : campus.target(p.place || p));
