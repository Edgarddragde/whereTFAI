import './style.css';
import { loadCampus } from './lib/campus.js';
import { createMapView } from './lib/mapview.js';
import { createSheet } from './sheet.js';
import { parseSchedule } from './lib/ics.js';
import { CATEGORIES } from './lib/categories.js';
import { esc, fmtDist, walkMinutes, fmtClock, haversine, inBounds } from './lib/geo.js';

const $ = sel => document.querySelector(sel);
const params = new URLSearchParams(location.search);
const campusId = params.get('campus') || 'calpoly';
const DAY_LABELS = { MO: 'Mon', TU: 'Tue', WE: 'Wed', TH: 'Thu', FR: 'Fri', SA: 'Sat', SU: 'Sun' };
const DAY_ORDER = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const PASSING_MIN = 10;
const MIN_WALLS = 30;

let campus, mv, sheet;

const S = {
  tab: 'explore',
  view: 'explore',
  place: null,
  floor: null,
  room: null,
  event: null,
  cat: null,
  query: '',
  pick: false,
  me: null,
  onCampus: false,
  stops: [],
  legs: [],
  classes: [],
  day: null
};

const ME = { id: 'me', kind: 'me', name: 'My location' };
const coordOf = p => (p.id === 'me' ? S.me : campus.target(p));

boot().catch(err => {
  console.error(err);
  $('#sheet-title').textContent = 'Could not load the map';
  $('#sheet-body').innerHTML = `<p class="empty">Check your connection and reload.</p>`;
});

async function boot() {
  campus = await loadCampus(campusId);
  const man = campus.manifest;
  document.title = `${man.name} Map`;
  document.documentElement.style.setProperty('--accent', man.accent || '#1f6f4a');
  $('#search').placeholder = `Search ${man.name}`;

  sheet = createSheet($('#sheet'), {
    onChange: (snap, h) => {
      mv?.setBottomPadding(snap === 'full' ? sheet_half() : h);
      if (snap !== 'full' && S.view === 'search' && document.activeElement === $('#search')) $('#search').blur();
    }
  });
  renderChips();
  render();

  mv = await createMapView({
    container: 'map', campus,
    terrain: params.get('terrain') === '1',
    onSelect: place => openPlace(place),
    onDeselect: () => { if (S.view === 'place') closeOverlay(); else if (sheet.snap === 'full') sheet.set('half'); }
  });
  mv.setBottomPadding(sheet.height());
  $('#terrain').classList.toggle('on', params.get('terrain') === '1');
  if (import.meta.env.DEV) window.mv = mv;
  $('#app').classList.add('ready');
  window.dispatchEvent(new Event('campus-ready'));

  loadSavedSchedule();
  campus.loadRooms().then(() => { placeEvents(); render(); syncMarkers(); });
  const linked = campus.byId.get(decodeURIComponent(location.hash.replace(/^#p=/, '')));
  if (linked) openPlace(linked);
  else mv.home();
}

const sheet_half = () => Math.round(window.innerHeight * 0.42);

function go(view, snap) {
  S.view = view;
  render();
  if (snap) sheet.set(snap);
  $('#sheet-body').scrollTop = 0;
  syncMarkers();
}

function placeEvents() {
  for (const e of campus.events) {
    if (!e.place) continue;
    const at = e.room ? campus.roomPoint(e.place, e.room) : null;
    e.roomAt = at && (campus.facility(e.place).levels.find(l => l.page === at.page).walls || 0) >= MIN_WALLS ? at : null;
    e.coord = e.roomAt?.coord || e.place.center;
  }
}

function leavePlace() {
  S.place = null;
  S.floor = null;
  S.room = null;
  S.event = null;
  mv.select(null);
  mv.setIndoor(null);
}

async function showFloor(page, { fit = true } = {}) {
  const place = S.place;
  const levels = await campus.indoor(place);
  if (S.place !== place) return;
  const level = levels?.find(l => l.page === page);
  if (!level) {
    S.floor = null;
    mv.setIndoor(null);
    render();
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
  render();
  syncMarkers();
}

function openEvent(e) {
  if (!e.place) { if (/^https?:\/\//.test(e.link)) window.open(e.link, '_blank', 'noopener'); return; }
  openPlace(e.place, { fly: !e.roomAt });
  S.event = e;
  if (e.roomAt) { S.room = e.roomAt.n; showFloor(e.roomAt.page); }
  else render();
}

function setTab(tab) {
  S.tab = tab;
  leavePlace();
  S.pick = false;
  clearSearch();
  clearCategory(false);
  go(tab, 'half');
  syncMarkers();
}

function closeOverlay() {
  leavePlace();
  S.pick = false;
  history.replaceState(null, '', location.pathname + location.search);
  if (S.cat) go('category', 'half');
  else if (S.stops.length && S.view === 'place') go('route', 'half');
  else go(S.tab, 'half');
  syncMarkers();
}

function openPlace(place, { fly = true } = {}) {
  if (S.place !== place) mv.setIndoor(null);
  S.floor = null;
  S.room = null;
  S.event = null;
  S.place = place;
  S.pick = false;
  $('#search').value = ''; S.query = '';
  $('#search').blur();
  mv.select(place);
  if (fly) mv.focus(place.center);
  history.replaceState(null, '', `${location.pathname}${location.search}#p=${encodeURIComponent(place.id)}`);
  go('place', 'half');
}

function render() {
  const v = VIEWS[S.view]();
  $('#sheet-title').textContent = v.title;
  $('#sheet-sub').textContent = v.sub || '';
  $('#sheet-sub').hidden = !v.sub;
  $('#sheet-close').hidden = !v.close;
  $('#sheet-body').innerHTML = v.html;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === S.tab));
  document.querySelectorAll('#chips button').forEach(b => b.classList.toggle('on', b.dataset.cat === S.cat));
}

const roomLabel = (place, room) => {
  const r = String(room || '').replace(/^0+(?=\w)/, '');
  if (!r) return '';
  const floor = campus.floorOf(place, r);
  return ` · Room ${r}${floor && !/^Page/.test(floor) ? ` (${floor})` : ''}`;
};

function floorsHtml(fac) {
  if (!fac?.levels.length) return '';
  const rows = fac.levels.map(l => {
    const rooms = l.rooms.filter(r => !r.kind);
    const detail = l.scanned || rooms.length < 2 ? 'Room numbers not available' : `${rooms.length} rooms · ${rooms[0].n} to ${rooms[rooms.length - 1].n}`;
    const main = `<span class="row-main"><b>${esc(l.label)}</b><small>${esc(detail)}</small></span>`;
    if (!l.t || (l.walls || 0) < MIN_WALLS || S.place?.noIndoor) return `<div class="row">${main}<span class="row-meta">No layout</span></div>`;
    const on = S.floor === l.page;
    return `<button class="row floor ${on ? 'on' : ''}" data-act="floor" data-page="${l.page}">${main}<span class="row-meta">${on ? 'Showing' : rooms.length < 2 ? 'Show layout' : 'Show rooms'}</span></button>`;
  }).join('');
  const plan = /^https:\/\//.test(fac.plan || '') ? `<a class="row" href="${esc(fac.plan)}" target="_blank" rel="noopener"><span class="row-main"><b>Floor plan</b><small>Official PDF</small></span><span class="row-meta">↗</span></a>` : '';
  const back = S.floor != null ? `<button class="link" data-act="floor-off">Back to 3D</button>` : '';
  const unsure = S.floor != null && fac.levels.find(l => l.page === S.floor)?.unsure ? `<p class="hint">This plan may be turned around on the map. Check against the official PDF.</p>` : '';
  return `<h3>Floors ${back}</h3>${unsure}${rows}${plan}`;
}

function eventCard(e) {
  if (!e) return '';
  const where = e.roomAt ? `Room ${e.roomAt.n} · ${e.roomAt.label}` : e.room ? `Room ${String(e.room).replace(/^0+/, '')} · room not on the map, showing the building` : 'Showing the building';
  const link = /^https?:\/\//.test(e.link) ? `<a class="link" href="${esc(e.link)}" target="_blank" rel="noopener">Details ↗</a>` : '';
  return `<div class="event-card"><span class="time">${fmtClock(e.startMin)}</span><span class="row-main"><b>${esc(e.title)}</b><small>${esc(where)}</small></span>${link}</div>`;
}

const distFromMe = p => (S.me && S.onCampus ? haversine(S.me, p.center) : null);
const walkLabel = m => `${walkMinutes(m)} min walk`;

const GROUNDS = {
  lawn: { label: 'Lawn', icon: '🌳' },
  field: { label: 'Sports field', icon: '⚽' },
  stadium: { label: 'Stadium', icon: '🏟' },
  court: { label: 'Court', icon: '🎾' },
  track: { label: 'Running track', icon: '🏃' },
  water: { label: 'Water', icon: '💧' },
  pool: { label: 'Pool', icon: '🏊' }
};

function placeSub(p) {
  if (p.kind === 'ground') return [GROUNDS[p.ground]?.label, p.sport].filter(Boolean).join(' · ');
  if (p.kind === 'building') return p.bldg ? `Building ${p.number.replace(/^0+/, '').replace(/-0$/, '')}` : 'Building';
  const cat = CATEGORIES[p.cat];
  const bits = [p.unnamed ? null : cat.one, p.host ? `in ${p.host.name}` : null].filter(Boolean);
  return bits.join(' · ') || cat.label;
}

function row(p, extra = '') {
  const d = distFromMe(p);
  const icon = p.kind === 'poi' ? CATEGORIES[p.cat].icon : p.kind === 'ground' ? GROUNDS[p.ground]?.icon || '🌳' : (p.bldg || '⌂');
  const color = p.kind === 'poi' ? CATEGORIES[p.cat].color : p.kind === 'ground' ? (['water', 'pool'].includes(p.ground) ? '#1c7ed6' : ['court', 'track'].includes(p.ground) ? '#a07b4a' : '#2b8a3e') : 'var(--accent)';
  return `<button class="row" data-act="place" data-id="${esc(p.id)}">
    <span class="badge ${p.kind === 'ground' ? 'poi' : p.kind}" style="--c:${color}">${esc(icon)}</span>
    <span class="row-main"><b>${esc(p.name)}</b><small>${esc(extra || placeSub(p))}</small></span>
    ${d != null ? `<span class="row-meta">${walkMinutes(d)} min</span>` : ''}
  </button>`;
}

const localDate = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function eventState(e) {
  const today = localDate(new Date());
  if (!campus.eventsDate || campus.eventsDate > today) return 'upcoming';
  if (campus.eventsDate < today) return 'past';
  const now = new Date().getHours() * 60 + new Date().getMinutes();
  return now >= e.endMin ? 'past' : now >= e.startMin ? 'live' : 'upcoming';
}

const currentEvents = () => campus.events.filter(e => eventState(e) !== 'past');

function eventTime(e) {
  return `<span class="time">${fmtClock(e.startMin)}${eventState(e) === 'live' ? '<i class="live">Live</i>' : ''}</span>`;
}

function eventRow(e) {
  const where = e.online ? 'Online' : e.place ? `${e.place.name}${roomLabel(e.place, e.room)}` : (e.building_name || '').trim() || 'Location TBA';
  const attrs = `data-act="event" data-id="${e.id}"`;
  return `<button class="row" ${attrs}>
    ${eventTime(e)}
    <span class="row-main"><b>${esc(e.title)}</b><small>${esc(where)}</small></span>
    ${e.place ? '' : '<span class="row-meta">↗</span>'}
  </button>`;
}

const eventsLabel = () => {
  if (!campus.eventsDate) return 'Events';
  const d = new Date(`${campus.eventsDate}T12:00:00`);
  const today = new Date().toDateString() === d.toDateString();
  return today ? 'Today' : d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
};

const VIEWS = {
  explore() {
    const man = campus.manifest;
    const featured = (man.featured || []).map(n => campus.byBldg.get(String(n))).filter(Boolean);
    const upcoming = currentEvents().slice(0, 3);
    let nearby = '';
    if (S.me && S.onCampus) {
      const near = campus.places.map(p => [haversine(S.me, p.center), p]).sort((a, b) => a[0] - b[0]).slice(0, 4);
      nearby = `<h3>Near you</h3>${near.map(([, p]) => row(p)).join('')}`;
    }
    return {
      title: man.name,
      sub: 'Tap a building or search to get around',
      html: `
        ${S.stops.length ? `<button class="banner" data-act="show-route">Continue your route · ${S.stops.length} stop${S.stops.length > 1 ? 's' : ''} →</button>` : ''}
        <h3>Popular spots</h3>
        <div class="cards">${featured.map(p => `
          <button class="card" data-act="place" data-id="${esc(p.id)}">
            <span class="card-num">${esc(p.bldg)}</span>
            <b>${esc(p.name)}</b>
          </button>`).join('')}
        </div>
        ${nearby}
        ${upcoming.length ? `<h3>Happening ${eventsLabel() === 'Today' ? 'today' : esc(eventsLabel())} <button class="link" data-act="tab" data-tab="events">See all</button></h3>${upcoming.map(eventRow).join('')}` : ''}
        <h3>Your day</h3>
        <button class="row" data-act="tab" data-tab="schedule">
          <span class="badge building">🗓</span>
          <span class="row-main"><b>${S.classes.length ? 'My class schedule' : 'Add your class schedule'}</b>
          <small>${S.classes.length ? `${S.classes.length} classes · see the walk between them` : 'Import a calendar file to map the walk between classes'}</small></span>
        </button>`
    };
  },

  search() {
    const results = S.query ? campus.search(S.query) : campus.places.filter(p => p.kind === 'building').sort((a, b) => a.name.localeCompare(b.name));
    return {
      title: S.pick ? (S.stops.length === 1 ? 'Where are you starting?' : 'Add a stop') : S.query ? `${results.length} result${results.length === 1 ? '' : 's'}` : 'All buildings',
      close: true,
      html: `${S.pick && S.me && S.onCampus && !S.stops.includes(ME) ? `<button class="row" data-act="pick-me"><span class="badge me">◎</span><span class="row-main"><b>My location</b></span></button>` : ''}
        ${results.map(p => row(p)).join('') || `<p class="empty">Nothing found for “${esc(S.query)}”. Try a building name or number.</p>`}`
    };
  },

  category() {
    const cat = CATEGORIES[S.cat];
    const list = campus.pois.filter(p => p.cat === S.cat).concat(campus.places.filter(p => p.cats?.includes(S.cat)));
    const ref = S.me && S.onCampus ? S.me : null;
    list.sort((a, b) => ref ? haversine(ref, a.center) - haversine(ref, b.center) : (a.unnamed - b.unnamed) || a.name.localeCompare(b.name));
    return {
      title: cat.label,
      sub: `${list.length} on campus${ref ? ' · nearest first' : ''}`,
      close: true,
      html: list.map(p => row(p, p.kind === 'poi' ? (p.host ? `in ${p.host.name}` : p.tags.operator || cat.one) : '')).join('')
    };
  },

  place() {
    const p = S.place;
    const d = distFromMe(p);
    const inRoute = S.stops.includes(p);
    const t = p.tags || {};
    const facts = [];
    const fac = campus.facility(p);
    if (d != null) facts.push(`🚶 ${walkLabel(d)} · ${fmtDist(d)} away`);
    if (fac?.floors) facts.push(`🏢 ${fac.floors} floor${fac.floors === 1 ? '' : 's'}${fac.year ? ` · opened ${fac.year}` : ''}`);
    if (t.level != null && p.kind === 'poi') facts.push(`Floor ${Number(t.level) + 1 || t.level}`);
    if (t.wheelchair === 'yes') facts.push('♿ Wheelchair accessible');
    const inside = p.kind === 'building' ? campus.poisIn(p).filter(x => !x.unnamed) : [];
    const events = p.kind === 'building' ? campus.eventsAt(p).filter(e => eventState(e) !== 'past') : [];
    return {
      title: p.name,
      sub: placeSub(p),
      close: true,
      html: `
        ${eventCard(S.event)}
        <div class="actions">
          <button class="btn primary" data-act="directions">Directions</button>
          ${S.stops.length && !inRoute ? `<button class="btn" data-act="add-stop">Add to route</button>` : ''}
          <button class="btn" data-act="share">Share</button>
        </div>
        ${facts.length ? `<ul class="facts">${facts.map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
        ${p.host ? `<h3>Located in</h3>${row(p.host)}` : ''}
        ${events.length ? `<h3>Events here ${eventsLabel() === 'Today' ? 'today' : ''}</h3>${events.map(e => `<a class="row" href="${esc(e.link)}" target="_blank" rel="noopener">${eventTime(e)}<span class="row-main"><b>${esc(e.title)}</b><small>${e.room ? `Room ${esc(e.room.replace(/^0+/, ''))}` : 'Details'}</small></span><span class="row-meta">↗</span></a>`).join('')}` : ''}
        ${floorsHtml(fac)}
        ${inside.length ? `<h3>Inside</h3>${inside.map(x => row(x, CATEGORIES[x.cat].one)).join('')}` : ''}`
    };
  },

  route() {
    const total = S.legs.reduce((s, l) => s + (l?.dist || 0), 0);
    const one = S.stops.length === 1;
    return {
      title: one ? `To ${S.stops[0].name}` : 'Your route',
      sub: one ? 'Choose where you are starting from' : `${walkLabel(total)} · ${fmtDist(total)}`,
      close: true,
      html: `
        <ol class="stops">${S.stops.map((p, i) => `
          ${i > 0 ? `<li class="leg">${S.legs[i] ? `${walkLabel(S.legs[i].dist)} · ${fmtDist(S.legs[i].dist)}${S.legs[i].steps ? ' · stairs' : ''}` : 'No walking path found'}</li>` : ''}
          <li class="stop">
            <span class="stop-n ${p.id === 'me' ? 'me' : ''}">${p.id === 'me' ? '◎' : String.fromCharCode(65 + i)}</span>
            <button class="stop-name" data-act="${p.id === 'me' ? 'locate' : 'place'}" data-id="${esc(p.id)}">${esc(p.name)}</button>
            <button class="x" data-act="remove-stop" data-i="${i}" aria-label="Remove stop">✕</button>
          </li>`).join('')}
        </ol>
        ${one && !(S.me && S.onCampus) ? `<p class="hint">Turn on location while you are on campus, or pick a starting building.</p>` : ''}
        <div class="actions">
          <button class="btn primary" data-act="pick-stop">${one ? 'Choose start' : 'Add stop'}</button>
          ${one && S.me && S.onCampus ? `<button class="btn" data-act="pick-me">From my location</button>` : ''}
          ${S.stops.length > 1 ? `<button class="btn" data-act="reverse">Reverse</button>` : ''}
          <button class="btn" data-act="clear-route">Clear</button>
        </div>`
    };
  },

  events() {
    const list = currentEvents();
    const mapped = list.filter(e => e.place).length;
    const live = list.filter(e => eventState(e) === 'live').length;
    return {
      title: `Events · ${eventsLabel()}`,
      sub: list.length ? `${list.length} event${list.length === 1 ? '' : 's'}${live ? ` · ${live} live now` : ''} · ${mapped} on the map${list.length > mapped ? ` · ${list.length - mapped} list only` : ''}` : '',
      html: list.map(eventRow).join('') || `<p class="empty">${campus.events.length ? 'No more events today.' : 'No events listed.'}</p>`
    };
  },

  schedule() {
    if (!S.classes.length) {
      return {
        title: 'My schedule',
        sub: 'See the walk between your classes',
        html: `
          <p class="hint">Export your class schedule as a calendar (.ics) file from your student portal, then add it here. It stays on this device.</p>
          <div class="actions">
            <label class="btn primary">Add calendar file<input id="ics" type="file" accept=".ics,text/calendar" hidden></label>
            ${campus.sampleScheduleUrl ? `<button class="btn" data-act="sample">Try a sample</button>` : ''}
          </div>`
      };
    }
    const days = DAY_ORDER.filter(d => S.classes.some(c => c.days.includes(d)));
    const today = S.classes.filter(c => c.days.includes(S.day)).sort((a, b) => a.startMin - b.startMin);
    let html = `<div class="days">${days.map(d => `<button class="${d === S.day ? 'on' : ''}" data-act="day" data-day="${d}">${DAY_LABELS[d]}</button>`).join('')}</div>`;
    let prev = null;
    for (const c of today) {
      if (prev?.place && c.place && prev.place !== c.place) {
        const leg = campus.graph.route(campus.target(prev.place), campus.target(c.place));
        if (leg) {
          const gap = c.startMin - prev.endMin, need = walkMinutes(leg.dist);
          html += `<div class="walk ${need > gap ? 'tight' : ''}">↓ ${need} min walk · ${fmtDist(leg.dist)}${need > gap ? ` · only ${Math.max(gap, 0)} min between classes` : ''}</div>`;
        }
      }
      html += `<button class="row" ${c.place ? `data-act="place" data-id="${esc(c.place.id)}"` : 'disabled'}>
        <span class="time">${fmtClock(c.startMin)}</span>
        <span class="row-main"><b>${esc(c.code)}${c.title ? ` · ${esc(c.title)}` : ''}</b>
        <small>${c.place ? esc(`${c.place.name}${roomLabel(c.place, c.room)}`) : `${esc(c.loc)} · not on the map`}</small></span>
      </button>`;
      prev = c;
    }
    const routable = new Set(today.filter(c => c.place).map(c => c.place)).size;
    html += `<div class="actions">
      ${routable > 1 ? `<button class="btn primary" data-act="walk-day">Show ${DAY_LABELS[S.day]} route</button>` : ''}
      <button class="btn" data-act="remove-schedule">Remove schedule</button>
    </div>`;
    return { title: 'My schedule', sub: `${today.length} class${today.length === 1 ? '' : 'es'} on ${DAY_LABELS[S.day]}`, html };
  }
};

function renderChips() {
  const counts = {};
  for (const p of campus.pois) counts[p.cat] = (counts[p.cat] || 0) + 1;
  $('#chips').innerHTML = Object.entries(CATEGORIES).filter(([k]) => counts[k])
    .map(([k, c]) => `<button data-cat="${k}"><span>${c.icon}</span>${c.label}</button>`).join('');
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
      html: esc(fmtClock(e.startMin).replace(':00', '').replace(' AM', 'a').replace(' PM', 'p')),
      label: `${fmtClock(e.startMin)} ${e.title}`, onClick: () => openEvent(e)
    };
  });
}

function syncMarkers() {
  if (!mv) return;
  if (S.view === 'place' && S.place) {
    const here = currentEvents().filter(e => e.place === S.place && e.coord && (S.floor == null || e.roomAt?.page === S.floor));
    mv.setMarkers(eventMarkers(here));
  } else if (S.cat) {
    const cat = CATEGORIES[S.cat];
    const list = campus.pois.filter(p => p.cat === S.cat).concat(campus.places.filter(p => p.cats?.includes(S.cat)));
    mv.setMarkers(list.map(p => ({ coord: p.center, html: cat.icon, color: cat.color, label: p.name, onClick: () => openPlace(p) })));
  } else if (S.tab === 'events' && S.view === 'events') {
    mv.setMarkers(eventMarkers(currentEvents().filter(e => e.place && e.coord)));
  } else mv.setMarkers([]);
}

function clearCategory(rerender = true) {
  S.cat = null;
  if (rerender) { go(S.tab, 'half'); syncMarkers(); }
}

function updateRoute({ fit = true } = {}) {
  S.stops = S.stops.filter(p => p.id !== 'me' || S.me);
  S.legs = S.stops.map((p, i) => (i === 0 ? null : campus.graph.route(coordOf(S.stops[i - 1]), coordOf(p))));
  const lines = S.legs.filter(Boolean).map(l => l.coords);
  mv.setRoute(lines, S.stops.map((p, i) => ({ coord: coordOf(p), label: p.id === 'me' ? '' : String.fromCharCode(65 + i) })).filter(s => s.label));
  if (fit && S.stops.length) {
    if (lines.length) mv.fit(lines.flat());
    else mv.focus(coordOf(S.stops[0]));
  }
}

function directionsTo(place) {
  leavePlace();
  S.stops = S.me && S.onCampus ? [ME, place] : [place];
  updateRoute();
  go('route', 'half');
  if (S.stops.length === 1 && S.me && !S.onCampus) toast('You are off campus, so pick a starting building.');
}

function addStop(place) {
  if (S.stops.includes(place)) return;
  if (S.stops.length === 1 && S.pick) S.stops.unshift(place);
  else S.stops.push(place);
  S.pick = false;
  leavePlace();
  clearSearch();
  updateRoute();
  go('route', 'half');
}

function clearSearch() {
  S.query = '';
  $('#search').value = '';
  $('#search-clear').hidden = true;
  $('#search').blur();
}

let watchId = null;
function locate() {
  if (!navigator.geolocation) return toast('Location is not available in this browser.');
  if (S.me) {
    if (S.onCampus) mv.focus(S.me, 17); else toast('You are not on campus right now.');
    return;
  }
  $('#locate').classList.add('busy');
  let first = true;
  watchId = navigator.geolocation.watchPosition(pos => {
    const next = [pos.coords.longitude, pos.coords.latitude];
    const moved = !S.me || haversine(S.me, next) > 12;
    S.me = next;
    S.onCampus = inBounds(next, campus.manifest.bounds, 0.002);
    mv.setUser(next);
    $('#locate').classList.remove('busy');
    $('#locate').classList.add('on');
    if (first) {
      first = false;
      if (S.onCampus) mv.focus(next, 17);
      else toast(`You are not at ${campus.manifest.name} yet. Showing the campus instead.`);
      render();
    } else if (moved) {
      if (S.stops.includes(ME)) updateRoute({ fit: false });
      if (['explore', 'category', 'route'].includes(S.view)) render();
    }
  }, err => {
    $('#locate').classList.remove('busy');
    toast(err.code === 1 ? 'Location permission was denied.' : 'Could not get your location.');
    if (watchId != null) navigator.geolocation.clearWatch(watchId);
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 });
}

const storeKey = () => `campusmap:ics:${campusId}`;

function setSchedule(text, save = true) {
  const classes = parseSchedule(text).map(c => ({ ...c, place: campus.findByLocation(c.loc) }));
  if (!classes.length) return toast('No classes found in that file.');
  S.classes = classes;
  const todayCode = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][new Date().getDay()];
  S.day = classes.some(c => c.days.includes(todayCode)) ? todayCode : DAY_ORDER.find(d => classes.some(c => c.days.includes(d)));
  if (save) { try { localStorage.setItem(storeKey(), text); } catch { } }
  if (S.view === 'schedule' || S.view === 'explore') render();
}

function loadSavedSchedule() {
  try {
    const text = localStorage.getItem(storeKey());
    if (text) setSchedule(text, false);
  } catch { }
}

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3500);
}

async function share(place) {
  const url = location.href;
  try {
    if (navigator.share) await navigator.share({ title: place.name, text: `${place.name} · ${campus.manifest.name}`, url });
    else { await navigator.clipboard.writeText(url); toast('Link copied.'); }
  } catch { }
}

const ACTIONS = {
  place: el => { const p = campus.byId.get(el.dataset.id); if (!p) return; if (S.pick) addStop(p); else openPlace(p); },
  event: el => { const e = campus.events[+el.dataset.id]; if (e) openEvent(e); },
  floor: el => showFloor(+el.dataset.page),
  'floor-off': () => { S.floor = null; S.room = null; mv.setIndoor(null); mv.focus(S.place.center); render(); syncMarkers(); },
  link: el => { if (/^https?:\/\//.test(el.dataset.href)) window.open(el.dataset.href, '_blank', 'noopener'); },
  tab: el => setTab(el.dataset.tab),
  directions: () => directionsTo(S.place),
  'add-stop': () => addStop(S.place),
  share: () => share(S.place),
  'show-route': () => { updateRoute(); go('route', 'half'); },
  'pick-stop': () => { S.pick = true; S.query = ''; $('#search').value = ''; go('search', 'full'); $('#search').focus(); },
  'pick-me': () => { S.pick = false; clearSearch(); if (!S.stops.includes(ME)) S.stops.unshift(ME); updateRoute(); go('route', 'half'); },
  'remove-stop': el => { S.stops.splice(+el.dataset.i, 1); updateRoute(); if (S.stops.length) render(); else closeOverlay(); },
  reverse: () => { S.stops.reverse(); updateRoute(); render(); },
  'clear-route': () => { S.stops = []; updateRoute(); closeOverlay(); },
  locate: () => locate(),
  day: el => { S.day = el.dataset.day; render(); },
  sample: async () => { setSchedule(await (await fetch(campus.sampleScheduleUrl)).text()); },
  'remove-schedule': () => { S.classes = []; try { localStorage.removeItem(storeKey()); } catch { } render(); },
  'walk-day': () => {
    const places = S.classes.filter(c => c.days.includes(S.day) && c.place).sort((a, b) => a.startMin - b.startMin).map(c => c.place);
    S.stops = places.filter((p, i) => p !== places[i - 1]);
    updateRoute();
    go('route', 'half');
  }
};

$('#sheet').addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (el) ACTIONS[el.dataset.act]?.(el);
});
$('#sheet').addEventListener('change', async e => {
  if (e.target.id === 'ics' && e.target.files[0]) setSchedule(await e.target.files[0].text());
});
$('#sheet-close').addEventListener('click', () => {
  if (S.view === 'category') clearCategory();
  else if (S.view === 'route') { go(S.tab, 'half'); syncMarkers(); }
  else { $('#search').value = ''; S.query = ''; closeOverlay(); }
});

$('#tabs').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b) setTab(b.dataset.tab);
});

$('#chips').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (S.cat === b.dataset.cat) return clearCategory();
  S.cat = b.dataset.cat;
  leavePlace();
  go('category', 'half');
  syncMarkers();
  mv.home();
});

const searchEl = $('#search');
searchEl.addEventListener('focus', () => { if (S.view !== 'search') { S.query = searchEl.value; go('search', 'full'); } else sheet.set('full'); });
searchEl.addEventListener('input', () => { S.query = searchEl.value; if (S.view !== 'search') go('search', 'full'); else render(); $('#search-clear').hidden = !S.query; });
$('#search-form').addEventListener('submit', e => {
  e.preventDefault();
  const first = campus.search(S.query)[0];
  if (first) (S.pick ? addStop : openPlace)(first);
});
$('#search-clear').addEventListener('click', () => { searchEl.value = ''; S.query = ''; $('#search-clear').hidden = true; if (S.view === 'search') render(); searchEl.focus(); });

$('#locate').addEventListener('click', locate);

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

window.addEventListener('offline', () => toast('You are offline. The map and directions still work.'));
let eventStates = '';
setInterval(() => {
  if (!campus) return;
  const states = campus.events.map(eventState).join();
  if (states === eventStates) return;
  eventStates = states;
  if (['explore', 'events', 'place'].includes(S.view)) render();
  syncMarkers();
}, 30000);

$('#terrain').addEventListener('click', () => { $('#terrain').classList.toggle('on', mv.toggleTerrain()); });
$('#tilt').addEventListener('click', () => { $('#tilt').textContent = mv.toggle3D() ? '2D' : '3D'; });
