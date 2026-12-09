import { reactive } from 'vue';

export const sheet = reactive({ snap: 'half', heights: { peek: 92, half: 300, full: 600 }, drag: null, instant: true });

export function measureSheet() {
  const cs = getComputedStyle(document.documentElement);
  const px = v => parseFloat(cs.getPropertyValue(v)) || 0;
  const vh = window.innerHeight;
  const full = vh - px('--tabs-h') - px('--top-h') - px('--safe-top') - px('--safe-bottom') - 8;
  sheet.heights = { peek: 92, half: Math.min(Math.round(vh * 0.42), full), full };
}

export function setSnap(snap, animate = true) {
  sheet.instant = !animate;
  sheet.drag = null;
  sheet.snap = snap;
}

export const sheetHeight = () => sheet.heights[sheet.snap];
export const halfHeight = () => Math.round(window.innerHeight * 0.42);

const ORDER = ['peek', 'half', 'full'];
let startY = 0, startH = 0, lastY = 0, lastT = 0, vel = 0, moved = false, active = false;

export const dragHandlers = {
  pointerdown(e) {
    if (e.target.closest('button, a, input')) return;
    active = true; moved = false;
    startY = lastY = e.clientY; lastT = e.timeStamp; vel = 0;
    startH = sheetHeight();
    e.currentTarget.setPointerCapture(e.pointerId);
  },
  pointermove(e) {
    if (!active) return;
    const dy = e.clientY - startY;
    if (Math.abs(dy) > 4) moved = true;
    const dt = e.timeStamp - lastT;
    if (dt > 0) vel = (e.clientY - lastY) / dt;
    lastY = e.clientY; lastT = e.timeStamp;
    sheet.drag = Math.max(sheet.heights.peek - 20, Math.min(sheet.heights.full, startH - dy));
  },
  pointerup: end,
  pointercancel: end
};

function end(e) {
  if (!active) return;
  active = false;
  if (!moved) return setSnap(sheet.snap === 'full' ? 'half' : ORDER[ORDER.indexOf(sheet.snap) + 1]);
  const h = startH - (e.clientY - startY) - vel * 180;
  let best = 'half', bd = Infinity;
  for (const k of ORDER) { const d = Math.abs(sheet.heights[k] - h); if (d < bd) { bd = d; best = k; } }
  setSnap(best);
}
