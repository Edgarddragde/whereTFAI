import { markRaw } from 'vue';
import { Trees, Goal, Trophy, LandPlot, Footprints, Droplet, WavesLadder, Volleyball, Building2 } from '@lucide/vue';
import { S, campus } from './state.js';
import { CATEGORIES } from '../lib/categories.js';
import { haversine, walkMinutes, fmtClock } from '../lib/geo.js';

export const GROUNDS = {
  lawn: { label: 'Lawn', icon: markRaw(Trees) },
  field: { label: 'Sports field', icon: markRaw(Goal) },
  stadium: { label: 'Stadium', icon: markRaw(Trophy) },
  court: { label: 'Court', icon: markRaw(LandPlot) },
  track: { label: 'Running track', icon: markRaw(Footprints) },
  water: { label: 'Water', icon: markRaw(Droplet) },
  pool: { label: 'Pool', icon: markRaw(WavesLadder) }
};

const SPORT_ICONS = { basketball: markRaw(LandPlot), beachvolleyball: markRaw(Volleyball), volleyball: markRaw(Volleyball), tennis: markRaw(LandPlot) };

function sportLabel(p) {
  const sport = (p.sport || '').replace('beachvolleyball', 'beach volleyball');
  return sport && !p.name.toLowerCase().includes(sport) ? sport : '';
}

export const isLink = url => /^https?:\/\//.test(url || '');
export const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
export const distFromMe = p => (S.me && S.onCampus ? haversine(S.me, p.center) : null);
export const walkLabel = m => `${walkMinutes(m)} min walk`;

export function placeSub(p) {
  if (p.kind === 'ground') return [GROUNDS[p.ground]?.label, sportLabel(p)].filter(Boolean).join(' · ');
  if (p.kind === 'building') return p.bldg ? `Building ${p.number.replace(/^0+/, '').replace(/-0$/, '')}` : 'Building';
  const cat = CATEGORIES[p.cat];
  const bits = [p.unnamed ? null : cat.one, p.host ? `in ${p.host.name}` : null].filter(Boolean);
  return bits.join(' · ') || cat.label;
}

export function placeBadge(p) {
  if (p.kind === 'poi') return { cls: 'poi', icon: CATEGORIES[p.cat].icon, color: CATEGORIES[p.cat].color };
  if (p.kind === 'ground') {
    const color = ['water', 'pool'].includes(p.ground) ? '#1c7ed6' : ['court', 'track'].includes(p.ground) ? '#a07b4a' : '#2b8a3e';
    return { cls: 'poi', icon: SPORT_ICONS[p.sport] || GROUNDS[p.ground]?.icon || GROUNDS.lawn.icon, color };
  }
  return p.bldg ? { cls: p.kind, text: p.bldg, color: 'var(--accent)' } : { cls: p.kind, icon: markRaw(Building2), color: 'var(--accent)' };
}

export function facility(place) {
  void S.rev;
  return campus.facility(place);
}

export function roomLabel(place, room) {
  void S.rev;
  const r = String(room || '').replace(/^0+(?=\w)/, '');
  if (!r) return '';
  const floor = campus.floorOf(place, r);
  return ` · Room ${r}${floor && !/^Page/.test(floor) ? ` (${floor})` : ''}`;
}

const localDate = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function eventState(e) {
  const now = new Date(S.now);
  const today = localDate(now);
  if (!campus.eventsDate || campus.eventsDate > today) return 'upcoming';
  if (campus.eventsDate < today) return 'past';
  const mins = now.getHours() * 60 + now.getMinutes();
  return mins >= e.endMin ? 'past' : mins >= e.startMin ? 'live' : 'upcoming';
}

export function currentEvents() {
  void S.rev;
  return campus.events.filter(e => eventState(e) !== 'past');
}

export function eventsLabel() {
  if (!campus.eventsDate) return 'Events';
  const d = new Date(`${campus.eventsDate}T12:00:00`);
  if (new Date(S.now).toDateString() === d.toDateString()) return 'Today';
  return d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
}

export function eventWhere(e) {
  if (e.online) return 'Online';
  if (e.place) return `${e.place.name}${roomLabel(e.place, e.room)}`;
  return (e.building_name || '').trim() || 'Location TBA';
}

export const shortClock = mins => fmtClock(mins).replace(':00', '').replace(' AM', 'a').replace(' PM', 'p');
