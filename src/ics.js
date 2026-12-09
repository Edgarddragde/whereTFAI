
const unfold = text => text.replace(/\r?\n[ \t]/g, '');

function parseEvents(text) {
  const events = [];
  let cur = null;
  for (const ln of unfold(text).split(/\r?\n/)) {
    if (ln === 'BEGIN:VEVENT') cur = {};
    else if (ln === 'END:VEVENT') { if (cur) events.push(cur); cur = null; }
    else if (cur) {
      const i = ln.indexOf(':');
      if (i > 0) cur[ln.slice(0, i).split(';')[0]] = ln.slice(i + 1);
    }
  }
  return events;
}

const minutes = v => {
  const m = (v || '').match(/\d{8}T(\d{2})(\d{2})/);
  return m ? +m[1] * 60 + +m[2] : null;
};
const unescape = s => (s || '').replace(/\\([,;\\])/g, '$1').replace(/\\n/gi, ' ').trim();
const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

export function parseSchedule(text) {
  const out = [];
  for (const ev of parseEvents(text)) {
    if (!ev.SUMMARY || !ev.LOCATION) continue;
    const startMin = minutes(ev.DTSTART);
    if (startMin == null) continue;
    let days = ((ev.RRULE || '').match(/BYDAY=([A-Z0-9,+-]+)/)?.[1] || '')
      .split(',').map(d => d.slice(-2)).filter(Boolean);
    if (!days.length) {
      const d = (ev.DTSTART || '').match(/(\d{4})(\d{2})(\d{2})/);
      if (d) days = [DAYS[new Date(+d[1], +d[2] - 1, +d[3]).getDay()]];
    }
    const loc = unescape(ev.LOCATION);
    const room = loc.match(/-\s*0*(\w+)\s*$/)?.[1] || '';
    out.push({
      code: unescape(ev.SUMMARY),
      title: unescape(ev.DESCRIPTION),
      startMin,
      endMin: minutes(ev.DTEND) ?? startMin + 50,
      days, loc, room
    });
  }
  return out;
}
