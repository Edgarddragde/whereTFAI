import { haversine } from './geo.js';

const SNAP = 1e5;
const keyOf = c => `${Math.round(c[0] * SNAP)},${Math.round(c[1] * SNAP)}`;

const COST = { steps: 1.6, service: 1.15, primary: 1.15, secondary: 1.15, tertiary: 1.15, unclassified: 1.15, residential: 1.15, living_street: 1.15 };

class MinHeap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v;
    let i = k.length;
    k.push(key); v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p]; v[i] = v[p]; i = p;
    }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v;
    const top = v[0], lastK = k.pop(), lastV = v.pop();
    const n = k.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lastK) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = lastK; v[i] = lastV;
    }
    return top;
  }
}

export function buildGraph(pathFeatures) {
  const index = new Map();
  const coords = [];
  const adj = [];

  const node = c => {
    const k = keyOf(c);
    let id = index.get(k);
    if (id === undefined) { id = coords.length; index.set(k, id); coords.push(c); adj.push([]); }
    return id;
  };

  for (const f of pathFeatures) {
    const cs = f.geometry.coordinates;
    const hw = f.properties.highway;
    const factor = COST[hw] || 1;
    const steps = hw === 'steps' ? 1 : 0;
    for (let i = 0; i < cs.length - 1; i++) {
      const a = node(cs[i]), b = node(cs[i + 1]);
      if (a === b) continue;
      const d = haversine(cs[i], cs[i + 1]);
      adj[a].push(b, d, d * factor, steps);
      adj[b].push(a, d, d * factor, steps);
    }
  }

  const comp = new Int32Array(coords.length).fill(-1);
  let main = -1, best = 0, cid = 0;
  for (let s = 0; s < coords.length; s++) {
    if (comp[s] !== -1) continue;
    let size = 0;
    const stack = [s];
    comp[s] = cid;
    while (stack.length) {
      const u = stack.pop(); size++;
      const e = adj[u];
      for (let i = 0; i < e.length; i += 4) if (comp[e[i]] === -1) { comp[e[i]] = cid; stack.push(e[i]); }
    }
    if (size > best) { best = size; main = cid; }
    cid++;
  }
  const mainNodes = [];
  for (let i = 0; i < coords.length; i++) if (comp[i] === main) mainNodes.push(i);

  function nearest(pt) {
    let bi = -1, bd = Infinity;
    const kx = Math.cos(pt[1] * Math.PI / 180);
    for (const i of mainNodes) {
      const c = coords[i];
      const dx = (c[0] - pt[0]) * kx, dy = c[1] - pt[1], d = dx * dx + dy * dy;
      if (d < bd) { bd = d; bi = i; }
    }
    return bi;
  }

  function shortest(start, goal) {
    const n = coords.length;
    const cost = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const prevEdge = new Int32Array(n).fill(-1);
    const heap = new MinHeap();
    cost[start] = 0;
    heap.push(0, start);
    while (heap.size) {
      const topCost = heap.k[0];
      const u = heap.pop();
      if (topCost > cost[u]) continue;
      if (u === goal) break;
      const e = adj[u];
      for (let i = 0; i < e.length; i += 4) {
        const v = e[i], nc = topCost + e[i + 2];
        if (nc < cost[v]) { cost[v] = nc; prev[v] = u; prevEdge[v] = i; heap.push(nc, v); }
      }
    }
    if (cost[goal] === Infinity) return null;
    const line = [];
    let dist = 0, steps = false;
    for (let v = goal; v !== -1; v = prev[v]) {
      line.push(coords[v]);
      if (prev[v] !== -1) {
        const e = adj[prev[v]], i = prevEdge[v];
        dist += e[i + 1];
        if (e[i + 3]) steps = true;
      }
    }
    return { dist, steps, coords: line.reverse() };
  }

  function route(from, to) {
    if (!mainNodes.length) return null;
    const a = nearest(from), b = nearest(to);
    const mid = shortest(a, b);
    if (!mid) return null;
    return {
      dist: mid.dist + haversine(from, coords[a]) + haversine(coords[b], to),
      steps: mid.steps,
      coords: [from, ...mid.coords, to]
    };
  }

  return { route, nearest, coordOf: i => coords[i], size: coords.length, connected: mainNodes.length };
}
