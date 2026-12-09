
export function createSheet(el, { onChange }) {
  const handle = el.querySelector('.sheet-head');
  let snap = 'half';
  let heights = {};

  function measure() {
    const cs = getComputedStyle(document.documentElement);
    const px = v => parseFloat(cs.getPropertyValue(v)) || 0;
    const vh = window.innerHeight;
    const full = vh - px('--tabs-h') - px('--top-h') - px('--safe-top') - px('--safe-bottom') - 8;
    heights = { peek: 92, half: Math.min(Math.round(vh * 0.42), full), full };
    el.style.height = `${full}px`;
  }

  function apply(animate = true) {
    const h = heights[snap];
    el.classList.toggle('dragging', !animate);
    el.style.transform = `translateY(${heights.full - h}px)`;
    el.style.setProperty('--visible', `${h}px`);
    document.documentElement.style.setProperty('--sheet-visible', `${h}px`);
    document.getElementById('fabs')?.classList.toggle('hide', snap === 'full');
    el.dataset.snap = snap;
    onChange?.(snap, h);
  }

  function set(next, animate = true) {
    snap = next;
    apply(animate);
  }

  let startY = 0, startH = 0, lastY = 0, lastT = 0, vel = 0, dragging = false, moved = false;
  handle.addEventListener('pointerdown', e => {
    if (e.target.closest('button, a, input')) return;
    dragging = true; moved = false;
    startY = lastY = e.clientY; lastT = e.timeStamp; vel = 0;
    startH = heights[snap];
    handle.setPointerCapture(e.pointerId);
  });
  handle.addEventListener('pointermove', e => {
    if (!dragging) return;
    const dy = e.clientY - startY;
    if (Math.abs(dy) > 4) moved = true;
    const dt = e.timeStamp - lastT;
    if (dt > 0) vel = (e.clientY - lastY) / dt;
    lastY = e.clientY; lastT = e.timeStamp;
    const h = Math.max(heights.peek - 20, Math.min(heights.full, startH - dy));
    el.classList.add('dragging');
    el.style.transform = `translateY(${heights.full - h}px)`;
  });
  const end = e => {
    if (!dragging) return;
    dragging = false;
    const order = ['peek', 'half', 'full'];
    if (!moved) {
      set(snap === 'full' ? 'half' : order[order.indexOf(snap) + 1]);
      return;
    }
    const h = startH - (e.clientY - startY) - vel * 180;
    let best = 'half', bd = Infinity;
    for (const k of order) { const d = Math.abs(heights[k] - h); if (d < bd) { bd = d; best = k; } }
    set(best);
  };
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);

  window.addEventListener('resize', () => { measure(); apply(false); });
  measure();
  apply(false);

  return { set, get snap() { return snap; }, height: () => heights[snap] };
}
