// The brush: a tuft of bristle groups, each holding its own water and carbon. Pressing lays more
// of the tuft on the paper, from the tip toward the belly; the tip trails behind the hand; a dry
// group stops reaching the low places in the paper, so a drying stroke breaks into streaks.
//
// Positions are in paper cells (0.5 mm). Water and carbon are in the paper's units (paper.js).
import { rng, CELL_MM } from './paper.js';

export const BRUSHES = {
  // length and belly width of the hair (mm), what it holds (ml); the paper wicks water from the
  // hairs as they pass over it (lay, per mm travelled) and, more slowly, while they rest (flow, /s)
  goat:  { name: 'Soft goat',  length: 30, belly: 10,  hold: 0.8, lay: 0.0008, flow: 0.07,  spring: 4,  spread: 1.25 },
  mixed: { name: 'Mixed hair', length: 24, belly: 7.5, hold: 0.5, lay: 0.00065, flow: 0.06, spring: 8,  spread: 1.1 },
  wolf:  { name: 'Wolf hair',  length: 18, belly: 5.5, hold: 0.3, lay: 0.00055, flow: 0.05,  spring: 14, spread: 1.0 },
};
const NU = 8, NV = 7;                 // groups along the length, and across
export const UNITS_PER_ML = 50000;   // paper water units in a millilitre (a cell holds ~0.02 mm³)

export function createBrush(type = 'mixed', seed = 3) {
  const T = BRUSHES[type], R = rng(seed);
  const groups = [];
  for (let a = 0; a < NU; a++) for (let b = 0; b < NV; b++) {
    const u = (a + 0.5) / NU, v = (b + 0.5) / NV * 2 - 1;
    // the belly holds more than the tip and the middle more than the edges; groups differ a
    // little, so they run dry unevenly
    const cap = (0.35 + u) * (1.15 - 0.3 * v * v) * (0.7 + 0.6 * R());
    groups.push({ u, v, a, b, cap, W: 0, I: 0 });
  }
  const sum = groups.reduce((s, g) => s + g.cap, 0);
  for (const g of groups) g.cap *= T.hold * UNITS_PER_ML / sum;
  const B = {
    type, T, groups,
    // the hand, the smoothed direction the hairs trail in, and a slant for side-brush strokes
    hand: null, dir: [0, -1], slant: 0, pressure: 0, down: false,
    get water() { return groups.reduce((s, g) => s + g.W, 0); },
    get carbon() { return groups.reduce((s, g) => s + g.I, 0); },
    get capacity() { return groups.reduce((s, g) => s + g.cap, 0); },
  };

  // dip into a container ({ water, carbon } in the same units, effectively unlimited if big):
  // groups up to `depth` (0 tip .. 1 the whole tuft) fill to capacity with its mix, trading
  // what they held
  B.dip = (box, depth = 1) => {
    const c = box.water > 0 ? box.carbon / box.water : 0;
    for (const g of groups) {
      if (g.u > depth) continue;
      // the hairs keep a little of what they had: dipping is a mix, not a swap; a shallow
      // container fills them only as far as it can
      const keep = 0.15, cg = g.W > 0 ? g.I / g.W : 0;
      const W = Math.min(g.cap, g.W + Math.max(0, box.water));
      if (W <= g.W) continue;
      const take = W - g.W;
      // what they had is diluted by what they take up, and they leave a little of it behind
      const I = Math.min(box.carbon + g.I, (W * c * (1 - keep) + W * cg * keep));
      box.water -= take; box.carbon -= I - g.I;
      g.W = W; g.I = I;
    }
    if (box.water < 1e-6) box.water = 0;
    if (box.carbon < 1e-6) box.carbon = 0;
  };
  // press the belly on the rim of a dish: squeeze out down to a fraction of capacity
  B.blot = (to = 0.55) => {
    const out = { water: 0, carbon: 0 };
    for (const g of groups) {
      const keep = Math.min(g.W, g.cap * to * (1.1 - 0.2 * g.u));
      if (g.W > keep) { const f = keep / g.W; out.water += g.W - keep; out.carbon += g.I * (1 - f); g.I *= f; g.W = keep; }
    }
    return out;
  };
  // inside the tuft, water creeps toward the drier tip and carbon evens out, slowly
  function settle(dt) {
    for (let b = 0; b < NV; b++) for (let a = 0; a < NU - 1; a++) {
      const g = groups[a * NV + b], h = groups[(a + 1) * NV + b];
      const fg = g.W / g.cap, fh = h.W / h.cap;
      const m = Math.min(1, dt * 1.2) * (fh - fg) * Math.min(g.cap, h.cap) * 0.5;
      if (m > 0) { const c = h.W > 0 ? h.I / h.W : 0; h.W -= m; g.W += m; h.I -= m * c; g.I += m * c; }
      // carbon diffuses between neighbouring groups
      const cg = g.W > 1e-9 ? g.I / g.W : 0, ch = h.W > 1e-9 ? h.I / h.W : 0;
      const d = Math.min(0.5, dt * 0.04) * (ch - cg) * Math.min(g.W, h.W) * 0.5;
      g.I += d; h.I -= d;
    }
  }

  // where each group touches the paper for the hand at (x, y) pressing with p (0..1)
  function footprint(x, y, p, out) {
    const len = T.length / CELL_MM * p, belly = T.belly / CELL_MM * (0.12 + 0.88 * p) * T.spread;
    // the hairs lie back along the trailing direction, turned by the slant
    const ca = Math.cos(B.slant), sa = Math.sin(B.slant);
    const dx = B.dir[0] * ca - B.dir[1] * sa, dy = B.dir[0] * sa + B.dir[1] * ca;
    const px = -dy, py = dx;
    out.length = 0;
    for (const g of groups) {
      // the belly sits under the hand; the tip lies back from it by the length laid down
      const along = (1 - g.u) * len;
      const half = belly / 2 * Math.pow(Math.sin(Math.PI / 2 * Math.min(1, g.u * 1.6)), 0.6);
      out.push({ g, x: x - dx * along + px * g.v * half, y: y - dy * along + py * g.v * half, r: Math.max(0.8, half / NV * 2.4 + 0.6) });
    }
    return out;
  }
  const fp = [];

  // move the hand; returns the cells the stroke laid down (for the GPU) and lays them on a CPU
  // paper if one is given. dt is the time since the last call.
  B.move = (x, y, p, dt, paper = null) => {
    const stamps = [];
    if (!B.hand) { B.hand = [x, y]; }
    const [hx, hy] = B.hand;
    const mx = x - hx, my = y - hy, dist = Math.hypot(mx, my);
    // the hairs trail behind the motion; springy hair follows a turn sooner
    if (dist > 0.01) {
      const k = 1 - Math.exp(-T.spring * dist * CELL_MM / 10);
      const nx = B.dir[0] * (1 - k) + (-mx / dist) * k, ny = B.dir[1] * (1 - k) + (-my / dist) * k;
      const l = Math.hypot(nx, ny) || 1;
      B.dir = [nx / l, ny / l];
    }
    settle(dt);
    if (p <= 0.01) { B.hand = [x, y]; B.pressure = 0; return stamps; }
    // walk the hand in small steps so the stamps overlap
    const n = Math.max(1, Math.ceil(dist / 0.7));
    for (let k = 1; k <= n; k++) {
      const t = k / n, cx = hx + mx * t, cy = hy + my * t, cp = B.pressure + (p - B.pressure) * t;
      footprint(cx, cy, cp, fp);
      const sub = dt / n, subMM = dist / n * CELL_MM;
      for (const f of fp) {
        const g = f.g;
        if (g.W <= 1e-6) continue;
        // only the part of the tuft pressed down touches; a wetter group reaches lower fibres
        const wetness = g.W / g.cap;
        const reach = Math.min(1, (0.4 + 0.9 * wetness) * (0.6 + 0.6 * cp));
        if (reach <= 0.05) continue;
        const out = g.W * (1 - Math.exp(-(T.flow * sub + T.lay * subMM))) * (0.4 + 0.6 * cp);
        const ink = g.W > 0 ? out * g.I / g.W : 0;
        let laid = out, inkLaid = ink;
        if (paper) [laid, inkLaid] = paper.stamp(f.x, f.y, f.r, out, ink, reach);
        else stamps.push(f.x, f.y, f.r, out, ink, reach);
        // on the GPU nothing reports back what landed; expect the mean contact for that reach
        if (!paper) { const m = meanContact(reach); laid = out * m; inkLaid = ink * m; }
        g.W -= laid; g.I -= inkLaid;
        if (g.W < 0) g.W = 0;
        if (g.I < 0) g.I = 0;
      }
    }
    B.hand = [x, y]; B.pressure = p;
    return stamps;
  };
  B.lift = () => { B.hand = null; B.pressure = 0; };
  B.footprint = (x, y, p) => footprint(x, y, p, []);
  return B;
}

// the average contact over the paper's height distribution, for a given reach (see paper.contact)
let MEAN = null;
export function setMeanContact(table) { MEAN = table; }
export function meanContact(reach) {
  if (!MEAN) return 1;
  const f = Math.max(0, Math.min(1, reach)) * (MEAN.length - 1), i = Math.floor(f), t = f - i;
  return i >= MEAN.length - 1 ? MEAN[MEAN.length - 1] : MEAN[i] * (1 - t) + MEAN[i + 1] * t;
}
