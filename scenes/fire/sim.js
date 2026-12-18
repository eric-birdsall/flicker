// Cabin fire: firebox simulation.
//
// Three coupled models, all in SI units (metres, kilograms, seconds, °C):
//   1. Rigid bodies: every piece of wood and every coal is a capsule with gravity, friction and stacking.
//   2. Solid thermochemistry: each piece is split into short segments along its length. A segment has a
//      surface shell and a core, each with its own temperature, wood and moisture, plus a char layer and ash.
//      Wood dries at 100 °C, pyrolyses (Arrhenius) into char and wood gas, char glows and oxidises.
//   3. Gas: a 2-D incompressible flow on a staggered grid carrying temperature, wood gas, oxygen and soot.
//      Air comes in under the grate, driven by the stack effect, and leaves through the flue. Flames are where
//      wood gas meets oxygen hot enough to burn; nothing about their shape is scripted.
// The pieces heat each other by radiation (view-factor exchange) and through the gas; the firebrick walls
// store heat and give it back. A fire keeps going only while its pieces keep each other hot.
'use strict';
(function (root) {

// ---------------- constants ----------------
const NX = 84, NY = 90;
const W = 0.56, DX = W / NX, H = NY * DX;   // firebox opening as seen from the front: 0.56 × 0.60 m
const DEPTH = 0.25;                          // effective depth of the gas slice
const VC = DX * DX * DEPTH;                  // gas cell volume
const TS = 3;                                // the solid phase runs this many times faster than real time
const SIG = 5.670e-8, EPS = 0.9, K0 = 273.15, T_ROOM = 20, G = 9.81;
const RHO_W = 550, RHO_C = 160, RHO_ASH = 500;
const C_W = 1500, C_C = 1000, C_H2O = 4186, C_ASH = 800, LV = 2.26e6, CP_GAS = 1150;
const Y_CHAR = 0.25;                 // char left per kg of wood pyrolysed
const H_PYRO = 9e5;                  // effective heat of gasification beyond sensible heating (endotherm + heating the escaping gas), J/kg
const H_VOL = 14e6;                  // wood gas heat of combustion, J/kg
const H_CHAR_S = 11e6, H_CHAR_G = 21e6;   // char → CO at the surface, CO → CO2 just above it
const O2_PER_FUEL = 5.6;             // kg of air-oxygen (normalised to air = 1) per kg wood gas, as mass fraction /0.23
const PYRO_A = 1.5e9, PYRO_E = 15035;     // 125 kJ/mol
const CHAR_A = 2.7e5, CHAR_E = 15000;
const K_WOOD = 0.15;
const SHELL = 0.005;                 // pyrolysing wood layer under the char, m
const SKIN = 0.0006;                 // thin surface skin that heats ahead of the wood, m
const VF = 0.075, FMAX = 0.78;       // view-factor scale between pieces, max share of the sky taken by neighbours
const GRATE_Y = 0.028, GRATE_R = 0.011;
const GRATE_X = []; for (let x = 0.06; x < W - 0.04; x += 0.054) GRATE_X.push(x);
const INLET = [0.025, W - 0.025], OUTLET = [0.19, 0.37];
const MAX_COALS = 200;

const KINDS = {
  twig:     { r: [0.0022, 0.0038], L: [0.16, 0.28], mc: 0.10, name: 'Twigs' },
  kindling: { r: [0.006, 0.009],  L: [0.24, 0.31], mc: 0.12, name: 'Kindling', split: true },
  small:    { r: [0.026, 0.032],  L: [0.28, 0.34], mc: 0.18, name: 'Small log' },
  medium:   { r: [0.040, 0.048],  L: [0.33, 0.39], mc: 0.20, name: 'Medium log' },
  large:    { r: [0.058, 0.066],  L: [0.38, 0.43], mc: 0.22, name: 'Large log', split: true },
};

const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const lerp = (r, t) => r[0] + (r[1] - r[0]) * t;
const pyroK = T => PYRO_A * Math.exp(-PYRO_E / (T + K0));
const shellFrac = r => { const d = Math.min(r, SHELL); return 1 - ((r - d) / r) ** 2; };
const T4 = T => { const k = T + K0; const k2 = k * k; return k2 * k2; };

// ---------------- geometry helpers ----------------
function segSeg(p1x, p1y, q1x, q1y, p2x, p2y, q2x, q2y, out) {
  const d1x = q1x - p1x, d1y = q1y - p1y, d2x = q2x - p2x, d2y = q2y - p2y, rx = p1x - p2x, ry = p1y - p2y;
  const a = d1x * d1x + d1y * d1y, e = d2x * d2x + d2y * d2y, f = d2x * rx + d2y * ry;
  let s, t;
  if (a <= 1e-12 && e <= 1e-12) { s = t = 0; }
  else if (a <= 1e-12) { s = 0; t = clamp(f / e, 0, 1); }
  else {
    const c = d1x * rx + d1y * ry;
    if (e <= 1e-12) { t = 0; s = clamp(-c / a, 0, 1); }
    else {
      const b = d1x * d2x + d1y * d2y, den = a * e - b * b;
      s = den > 1e-12 ? clamp((b * f - c * e) / den, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); }
      else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); }
    }
  }
  out[0] = s; out[1] = t;
}
function projT(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  return l2 < 1e-12 ? 0 : clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
}

// ---------------- simulation ----------------
function create() {
  const N = NX * NY;
  const F = {
    u: new Float32Array((NX + 1) * NY), v: new Float32Array(NX * (NY + 1)),
    u2: new Float32Array((NX + 1) * NY), v2: new Float32Array(NX * (NY + 1)),
    uFix: new Uint8Array((NX + 1) * NY), vFix: new Uint8Array(NX * (NY + 1)),
    T: new Float32Array(N).fill(T_ROOM), f: new Float32Array(N), o: new Float32Array(N).fill(1), s: new Float32Array(N),
    T2: new Float32Array(N), f2: new Float32Array(N), o2: new Float32Array(N), s2: new Float32Array(N),
    p: new Float32Array(N), div: new Float32Array(N), curl: new Float32Array(N),
    solid: new Uint8Array(N), solidT: new Float32Array(N), svx: new Float32Array(N), svy: new Float32Array(N),
    react: new Float32Array(N), emit: new Float32Array(N), por: new Float32Array(N), surfT: new Float32Array(N), vin: 0.05,
  };
  // static grate bars are solid gas cells
  F.grate = new Uint8Array(N);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const x = (i + 0.5) * DX, y = (j + 0.5) * DX;
    for (const gx of GRATE_X) if ((x - gx) ** 2 + (y - GRATE_Y) ** 2 < GRATE_R * GRATE_R) F.grate[i + j * NX] = 1;
  }

  // firebrick: a grid of back-wall patches and strips on the sides, floor and roof
  const BXN = 8, BYN = 8;
  const mkPatch = (x, y, A, kind) => ({ x, y, A, kind, T: T_ROOM, C: 4.2e4 * A, q: 0, cover: 0 });
  const walls = {
    back: [], left: [], right: [], floor: [], top: [], BXN, BYN,
  };
  for (let j = 0; j < BYN; j++) for (let i = 0; i < BXN; i++)
    walls.back.push(mkPatch((i + 0.5) * W / BXN, (j + 0.5) * H / BYN, (W / BXN) * (H / BYN), 'back'));
  for (let j = 0; j < BYN; j++) {
    walls.left.push(mkPatch(0, (j + 0.5) * H / BYN, (H / BYN) * 0.35, 'left'));
    walls.right.push(mkPatch(W, (j + 0.5) * H / BYN, (H / BYN) * 0.35, 'right'));
  }
  for (let i = 0; i < BXN; i++) {
    walls.floor.push(mkPatch((i + 0.5) * W / BXN, 0, (W / BXN) * 0.35, 'floor'));
    walls.top.push(mkPatch((i + 0.5) * W / BXN, H, (W / BXN) * 0.35, 'top'));
  }
  walls.all = [...walls.back, ...walls.left, ...walls.right, ...walls.floor, ...walls.top];
  // which back patch each gas cell sits in front of
  const cellPatch = new Uint8Array(N);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++)
    cellPatch[i + j * NX] = Math.min(BXN - 1, (i * BXN / NX) | 0) + Math.min(BYN - 1, (j * BYN / NY) | 0) * BXN;

  const CX = 12, CY = 13;   // coarse grid for flame radiation
  const sim = {
    W, H, NX, NY, DX, TS, T_ROOM, GRATE_X, GRATE_Y, GRATE_R, KINDS, OUTLET,
    t: 0, bodies: [], F, walls, cellPatch, nextId: 1,
    CX, CY, emitC: new Float32Array(CX * CY), emitCx: new Float32Array(CX * CY), emitCy: new Float32Array(CX * CY),
    air: 0.8, doorOpen: true, glass: { T: T_ROOM, q: 0 },
    tongs: { x: W / 2, y: H / 2, vx: 0, vy: 0, down: false, held: null, ax: 0, ay: 0, ang: 0, tip: false },
    match: null, sparks: [], ashLevel: 0.004,
    events: [], thermAcc: 0, thermDt: 1 / 20,
    stats: { hrr: 0, rad: 0, steam: 0, pyro: 0, glow: 0, coalGlow: 0, flame: 0, draft: 0, meanT: T_ROOM, status: '' },
    contacts: [], pool: [],
  };
  Object.assign(sim, api);
  return sim;
}

// ---------------- pieces ----------------
function segMassSolid(s) { return s.ws + s.wc + s.ch; }
function newSeg(r0, dl, mass, mc, T) {
  const fs = shellFrac(r0);
  return { Ts: T, Tp: T, Tc: T, ws: mass * fs, wc: mass * (1 - fs), mos: mass * fs * mc, moc: mass * (1 - fs) * mc,
           ch: 0, ash: 0, r: r0, r0, dl, m0: mass, q: 0, flame: false, vig: 0, o: 1, tg: T_ROOM, ug: 0, vol: 0, cox: 0, steam: 0, crack: 0,
           wx: 0, wy: 0, A: 0, pts: [], np: 0 };
}

function updateGeometry(b) {
  const segs = b.segs;
  if (b.kind === 'lighter') { b.r = 0.011; b.hl = 0.004; b.L = 0.03; b.m = 0.012; b.I = b.m * 4e-4 / 12; b.invM = 1 / b.m; b.invI = 1 / b.I; return; }
  let rmax = 0, m = 0;
  if (b.kind === 'coal') {
    const s = segs[0];
    const V = (s.ws + s.wc) / RHO_W + s.ch / RHO_C + s.ash / RHO_ASH;
    s.r = Math.max(0.0025, Math.cbrt(3 * V / (4 * Math.PI)));
    s.dl = 2 * s.r; s.A = 4 * Math.PI * s.r * s.r;
    rmax = s.r; m = segMassSolid(s) + s.mos + s.moc + s.ash;
    b.L = 2 * s.r; b.hl = 0;
  } else {
    for (let k = 0; k < segs.length; k++) {
      const s = segs[k];
      const V = (s.ws + s.wc) / RHO_W + s.ch / RHO_C + s.ash / RHO_ASH;
      s.r = Math.min(s.r0, Math.sqrt(Math.max(V, 0) / (Math.PI * s.dl)));
      s.A = 2 * Math.PI * s.r * s.dl + ((k === 0 || k === segs.length - 1) ? Math.PI * s.r * s.r : 0);
      rmax = Math.max(rmax, s.r);
      m += segMassSolid(s) + s.mos + s.moc + s.ash;
    }
    b.L = segs.length * b.dl;
    rmax = Math.max(rmax, 0.0025);
    b.hl = Math.max(0, b.L / 2 - rmax);
  }
  b.r = rmax;
  b.m = Math.max(m, 1e-4);
  b.I = b.kind === 'coal' ? 0.4 * b.m * b.r * b.r : b.m * (b.L * b.L / 12 + b.r * b.r / 4);
  b.invM = 1 / b.m; b.invI = 1 / b.I;
}

function makeBody(sim, kind, type, x, y, a, segs, dl) {
  const b = { id: sim.nextId++, kind, type, x, y, a, vx: 0, vy: 0, w: 0, segs, dl, seed: Math.random(),
              sleep: false, sleepT: 0, pvx: 0, pvy: 0, pw: 0, hit: 0, lastR: 0, age: 0 };
  updateGeometry(b);
  b.lastR = b.r;
  sim.bodies.push(b);
  return b;
}

function addWood(sim, type, x, y, a = 0, opts = {}) {
  const K = KINDS[type];
  const r0 = lerp(K.r, Math.random()), L = lerp(K.L, Math.random());
  const n = clamp(Math.round(L / 0.028), 3, 16), dl = L / n;
  const mc = (opts.mc ?? K.mc) * (0.85 + 0.3 * Math.random());
  const T = opts.T ?? T_ROOM;
  const segs = [];
  for (let k = 0; k < n; k++) {
    const thin = 1 - 0.12 * Math.random() * (type === 'twig' ? 1 : 0.3);   // twigs taper and vary
    const rr = r0 * thin;
    segs.push(newSeg(rr, dl, Math.PI * rr * rr * dl * RHO_W, mc, T));
  }
  const b = makeBody(sim, 'wood', type, x, y, a, segs, dl);
  b.split = !!K.split;
  return b;
}

function addCoal(sim, x, y, charMass, T, extra = {}) {
  const s = newSeg(0.01, 0.02, 0, 0, T);
  s.ws = extra.ws || 0; s.wc = extra.wc || 0; s.ch = charMass; s.ash = extra.ash || 0;
  s.mos = extra.mo || 0; s.Tc = s.Tp = T;
  const b = makeBody(sim, 'coal', 'coal', x, y, Math.random() * 6.28, [s], 0.02);
  s.r0 = s.r;
  b.vx = extra.vx || 0; b.vy = extra.vy || 0;
  return b;
}

function addLighter(sim, x, y) {
  const b = makeBody(sim, 'lighter', 'lighter', x, y, 0, [], 0.03);
  b.life = 420;   // paraffin cube: about seven minutes of steady flame (solid-phase time)
  return b;
}

function removeBody(sim, b) {
  const i = sim.bodies.indexOf(b);
  if (i >= 0) sim.bodies.splice(i, 1);
  if (sim.tongs.held === b) sim.tongs.held = null;
  wakeNear(sim, b, 0.03);
}

function wakeNear(sim, b, pad) {
  const ax = b.x, ay = b.y, ext = b.hl + b.r + pad;
  for (const o of sim.bodies) if (o.sleep && Math.abs(o.x - ax) < ext + o.hl + o.r && Math.abs(o.y - ay) < ext + o.hl + o.r) {
    o.sleep = false; o.sleepT = 0;
  }
}

function segWorld(b, k) {
  const c = Math.cos(b.a), s = Math.sin(b.a), u = -b.L / 2 + b.dl * (k + 0.5);
  return [b.x + c * u, b.y + s * u];
}

// split a wood body: segments [0,k) and (k,n) become new bodies, segment k becomes coals
function splitBody(sim, b, k) {
  const segs = b.segs, c = Math.cos(b.a), s = Math.sin(b.a);
  const parts = [segs.slice(0, k), segs.slice(k + 1)];
  const offs = [0, k + 1];
  const mid = segs[k], [mx, my] = segWorld(b, k);
  removeBody(sim, b);
  if (segMassSolid(mid) > 4e-4) breakToCoals(sim, mid, mx, my, b);
  else sim.ashLevel += mid.ash * 2e-3;
  parts.forEach((p, i) => {
    if (!p.length) return;
    const uc = -b.L / 2 + b.dl * (offs[i] + p.length / 2);
    const x = b.x + c * uc, y = b.y + s * uc;
    if (p.length * b.dl < 0.045) { for (const sg of p) breakToCoals(sim, sg, x, y, b); return; }
    const nb = makeBody(sim, 'wood', b.type, x, y, b.a, p, b.dl);
    nb.split = b.split; nb.seed = b.seed + i * 0.37;
    nb.vx = b.vx; nb.vy = b.vy; nb.w = b.w + (i ? -1 : 1) * 0.6;
  });
  sim.events.push({ type: 'break', x: mx, y: my, m: b.m });
}

function breakToCoals(sim, seg, x, y, from) {
  const tot = segMassSolid(seg);
  const n = clamp(Math.round(tot / 0.004), 1, 4);
  for (let i = 0; i < n; i++) {
    const f = 1 / n;
    addCoal(sim, x + (Math.random() - 0.5) * seg.dl, y + (Math.random() - 0.5) * seg.r, seg.ch * f, seg.Ts,
      { ws: seg.ws * f, wc: seg.wc * f, ash: seg.ash * f, Tc: seg.Tc, mo: (seg.mos + seg.moc) * f,
        vx: (from?.vx || 0) + (Math.random() - 0.5) * 0.2, vy: (from?.vy || 0) + Math.random() * 0.1 });
  }
}

// ---------------- rigid bodies ----------------
function axis(b, o) {
  const c = Math.cos(b.a) * b.hl, s = Math.sin(b.a) * b.hl;
  o[0] = b.x - c; o[1] = b.y - s; o[2] = b.x + c; o[3] = b.y + s;
}
const _A = [0, 0, 0, 0], _B = [0, 0, 0, 0], _st = [0, 0];

function contact(sim, a, b, px, py, nx, ny, depth, mu, kin) {
  const c = sim.pool.pop() || {};
  c.a = a; c.b = b; c.px = px; c.py = py; c.nx = nx; c.ny = ny; c.depth = depth; c.mu = mu; c.kin = kin || null;
  c.jn = 0; c.jt = 0; c.pj = 0;
  sim.contacts.push(c);
}

// candidate contact from axis point (ax,ay) on body A to axis point (bx,by) on body B
function tryPair(sim, A, B, ax, ay, bx, by, R, list) {
  const dx = bx - ax, dy = by - ay, d2 = dx * dx + dy * dy;
  if (d2 >= (R + 0.001) * (R + 0.001)) return;
  const d = Math.sqrt(d2);
  let nx, ny;
  if (d > 1e-6) { nx = dx / d; ny = dy / d; } else { nx = -Math.sin(A.a); ny = Math.cos(A.a); }
  list.push([ax + nx * A.r, ay + ny * A.r, nx, ny, R - d]);
}

const _cands = [];
function collidePair(sim, A, B) {
  axis(A, _A); axis(B, _B);
  const R = A.r + B.r;
  _cands.length = 0;
  segSeg(_A[0], _A[1], _A[2], _A[3], _B[0], _B[1], _B[2], _B[3], _st);
  const s = _st[0], t = _st[1];
  tryPair(sim, A, B, _A[0] + (_A[2] - _A[0]) * s, _A[1] + (_A[3] - _A[1]) * s, _B[0] + (_B[2] - _B[0]) * t, _B[1] + (_B[3] - _B[1]) * t, R, _cands);
  if (A.hl > 0.004 && B.hl > 0.004) {
    for (let e = 0; e < 4; e += 2) {
      const tb = projT(_A[e], _A[e + 1], _B[0], _B[1], _B[2], _B[3]);
      tryPair(sim, A, B, _A[e], _A[e + 1], _B[0] + (_B[2] - _B[0]) * tb, _B[1] + (_B[3] - _B[1]) * tb, R, _cands);
      const ta = projT(_B[e], _B[e + 1], _A[0], _A[1], _A[2], _A[3]);
      tryPair(sim, A, B, _A[0] + (_A[2] - _A[0]) * ta, _A[1] + (_A[3] - _A[1]) * ta, _B[e], _B[e + 1], R, _cands);
    }
  }
  if (!_cands.length) return;
  _cands.sort((p, q) => q[4] - p[4]);
  const c0 = _cands[0];
  contact(sim, A, B, c0[0], c0[1], c0[2], c0[3], c0[4], 0.55);
  const minSep = Math.max(0.012, 0.3 * Math.min(A.hl, B.hl));
  for (let i = 1; i < _cands.length; i++) {
    const c = _cands[i];
    if ((c[0] - c0[0]) ** 2 + (c[1] - c0[1]) ** 2 > minSep * minSep) { contact(sim, A, B, c[0], c[1], c[2], c[3], c[4], 0.55); break; }
  }
}

function collideStatic(sim, B, kin) {
  axis(B, _B);
  const r = B.r, ends = B.hl > 0 ? 2 : 1;
  // walls and floor (the ash bed sits on the floor)
  const floorY = sim.ashLevel;
  for (let e = 0; e < ends * 2; e += 2) {
    const x = _B[e], y = _B[e + 1];
    if (x - r < 0) contact(sim, null, B, x - r, y, 1, 0, r - x, 0.4);
    if (x + r > W) contact(sim, null, B, x + r, y, -1, 0, x + r - W, 0.4);
    if (y - r < floorY) contact(sim, null, B, x, y - r, 0, 1, floorY - (y - r), 0.7);
    if (y + r > H) contact(sim, null, B, x, y + r, 0, -1, y + r - H, 0.4);
  }
  // grate bars: iron circles
  const R = r + GRATE_R;
  if (Math.min(_B[1], _B[3]) - r < GRATE_Y + GRATE_R) {
    for (const gx of GRATE_X) {
      const t = projT(gx, GRATE_Y, _B[0], _B[1], _B[2], _B[3]);
      const qx = _B[0] + (_B[2] - _B[0]) * t, qy = _B[1] + (_B[3] - _B[1]) * t;
      const dx = qx - gx, dy = qy - GRATE_Y, d2 = dx * dx + dy * dy;
      if (d2 < R * R) {
        const d = Math.sqrt(d2) || 1e-6;
        contact(sim, null, B, gx + dx / d * GRATE_R, GRATE_Y + dy / d * GRATE_R, dx / d, dy / d, R - d, 0.35);
      }
    }
  }
  // the open tongs' tips push things around
  if (kin) {
    const R2 = r + kin.r;
    const t = projT(kin.x, kin.y, _B[0], _B[1], _B[2], _B[3]);
    const qx = _B[0] + (_B[2] - _B[0]) * t, qy = _B[1] + (_B[3] - _B[1]) * t;
    const dx = qx - kin.x, dy = qy - kin.y, d2 = dx * dx + dy * dy;
    if (d2 < R2 * R2) {
      const d = Math.sqrt(d2) || 1e-6;
      if (B.sleep) { B.sleep = false; B.sleepT = 0; }
      contact(sim, null, B, kin.x + dx / d * kin.r, kin.y + dy / d * kin.r, dx / d, dy / d, R2 - d, 0.3, kin);
    }
  }
}

function physicsStep(sim, h) {
  const bodies = sim.bodies, T = sim.tongs;
  for (const c of sim.contacts) sim.pool.push(c);
  sim.contacts.length = 0;

  for (const b of bodies) {
    if (b.sleep) continue;
    b.vy -= G * h;
    const lin = b.kind === 'coal' ? 0.4 : 0.15;
    b.vx *= 1 - lin * h; b.vy *= 1 - lin * h; b.w *= 1 - (b.kind === 'coal' ? 3 : 0.8) * h;
  }
  // tongs holding a piece: a stiff, force-limited grip
  const hb = T.held;
  if (hb) {
    hb.sleep = false;
    const c = Math.cos(hb.a), s = Math.sin(hb.a);
    const rx = c * T.ax - s * T.ay, ry = s * T.ax + c * T.ay;
    const px = hb.x + rx, py = hb.y + ry;
    const vax = hb.vx - hb.w * ry, vay = hb.vy + hb.w * rx;
    const tau = 0.045;
    const dvx = (T.x - px) / tau + T.vx - vax, dvy = (T.y - py) / tau + T.vy - vay;
    const im = hb.invM, ii = hb.invI;
    const k11 = im + ii * ry * ry, k12 = -ii * rx * ry, k22 = im + ii * rx * rx, det = k11 * k22 - k12 * k12;
    let jx = (k22 * dvx - k12 * dvy) / det, jy = (k11 * dvy - k12 * dvx) / det;
    const jmax = 90 * h, jl = Math.hypot(jx, jy);
    if (jl > jmax) { jx *= jmax / jl; jy *= jmax / jl; }
    hb.vx += jx * im; hb.vy += jy * im; hb.w += ii * (rx * jy - ry * jx);
    let da = T.ang - hb.a; da = Math.atan2(Math.sin(da), Math.cos(da));
    let jw = (da / 0.06 - hb.w) / ii;
    const tmax = 7 * h;
    hb.w += clamp(jw, -tmax, tmax) * ii;
  }
  // the open tips follow the hand but sweep through the space between, so a quick stroke still rakes
  let kin = null;
  if (T.down && !T.held && T.tip) {
    if (T.kx === undefined || !T.kOn) { T.kx = T.x; T.ky = T.y; }
    const ddx = T.x - T.kx, ddy = T.y - T.ky, dd = Math.hypot(ddx, ddy), stepMax = 0.006;
    const f = dd > stepMax ? stepMax / dd : 1;
    T.kx += ddx * f; T.ky += ddy * f;
    kin = { x: T.kx, y: T.ky, vx: ddx * f / h, vy: ddy * f / h, r: 0.011 };
    T.kOn = true;
  } else T.kOn = false;

  // contacts
  const n = bodies.length;
  const order = bodies.slice().sort((p, q) => (p.x - p.hl - p.r) - (q.x - q.hl - q.r));
  for (let i = 0; i < n; i++) {
    const A = order[i];
    collideStatic(sim, A, kin);
    const aMaxX = A.x + A.hl + A.r, aMinY = A.y - A.hl - A.r, aMaxY = A.y + A.hl + A.r;
    for (let j = i + 1; j < n; j++) {
      const B = order[j];
      if (B.x - B.hl - B.r > aMaxX + 0.002) break;
      if (A.sleep && B.sleep) continue;
      if (B.y - B.hl - B.r > aMaxY + 0.002 || B.y + B.hl + B.r < aMinY - 0.002) continue;
      collidePair(sim, A, B);
    }
  }

  // prepare
  const cs = sim.contacts;
  for (const c of cs) {
    const a = c.a, b = c.b;
    const ima = a && !a.sleep ? a.invM : 0, iia = a && !a.sleep ? a.invI : 0;
    const imb = b.sleep ? 0 : b.invM, iib = b.sleep ? 0 : b.invI;
    c.ima = ima; c.iia = iia; c.imb = imb; c.iib = iib;
    c.rax = a ? c.px - a.x : 0; c.ray = a ? c.py - a.y : 0;
    c.rbx = c.px - b.x; c.rby = c.py - b.y;
    const rna = c.rax * c.ny - c.ray * c.nx, rnb = c.rbx * c.ny - c.rby * c.nx;
    c.mn = 1 / Math.max(ima + imb + iia * rna * rna + iib * rnb * rnb, 1e-9);
    const tx = -c.ny, ty = c.nx;
    const rta = c.rax * ty - c.ray * tx, rtb = c.rbx * ty - c.rby * tx;
    c.mt = 1 / Math.max(ima + imb + iia * rta * rta + iib * rtb * rtb, 1e-9);
    const vn = relV(c, c.nx, c.ny);
    c.bounce = vn < -0.6 ? -0.15 * vn : 0;
    c.vn0 = vn;
  }
  for (let it = 0; it < 10; it++) {
    for (const c of cs) {
      const tx = -c.ny, ty = c.nx;
      // friction
      const vt = relV(c, tx, ty);
      let dt = -vt * c.mt;
      const maxF = c.mu * c.jn, jt0 = c.jt;
      c.jt = clamp(jt0 + dt, -maxF, maxF); dt = c.jt - jt0;
      applyImp(c, tx * dt, ty * dt);
      // normal
      const vn = relV(c, c.nx, c.ny);
      let dn = (c.bounce - vn) * c.mn;
      const jn0 = c.jn;
      c.jn = Math.max(0, jn0 + dn); dn = c.jn - jn0;
      applyImp(c, c.nx * dn, c.ny * dn);
    }
  }
  // split-impulse position correction
  for (const b of bodies) { b.pvx = 0; b.pvy = 0; b.pw = 0; }
  for (let it = 0; it < 4; it++) {
    for (const c of cs) {
      const a = c.a, b = c.b;
      let vn = (b.pvx - b.pw * c.rby) * c.nx + (b.pvy + b.pw * c.rbx) * c.ny;
      if (a) vn -= (a.pvx - a.pw * c.ray) * c.nx + (a.pvy + a.pw * c.rax) * c.ny;
      const target = Math.min(0.25, 0.25 * Math.max(0, c.depth - 0.0006) / h);
      let dp = (target - vn) * c.mn;
      const p0 = c.pj; c.pj = Math.max(0, p0 + dp); dp = c.pj - p0;
      const jx = c.nx * dp, jy = c.ny * dp;
      b.pvx += jx * c.imb; b.pvy += jy * c.imb; b.pw += c.iib * (c.rbx * jy - c.rby * jx);
      if (a) { a.pvx -= jx * c.ima; a.pvy -= jy * c.ima; a.pw -= c.iia * (c.rax * jy - c.ray * jx); }
    }
  }
  // wake sleepers hit hard, and record impacts for sound
  for (const c of cs) {
    const imp = c.jn;
    if (c.b.sleep && c.a && !c.a.sleep && (Math.abs(c.vn0) > 0.05 || c.a === T.held)) { c.b.sleep = false; c.b.sleepT = 0; }
    if (c.a && c.a.sleep && !c.b.sleep && (Math.abs(c.vn0) > 0.05 || c.b === T.held)) { c.a.sleep = false; c.a.sleepT = 0; }
    if (c.vn0 < -0.25) {
      const e = -c.vn0 * Math.min(c.b.m, c.a ? c.a.m : 99);
      c.b.hit = Math.max(c.b.hit, e);
    }
    if (c.kin && imp > 0) { c.b.sleep = false; }
  }
  // integrate
  for (const b of bodies) {
    if (b.sleep) continue;
    b.x += (b.vx + b.pvx) * h; b.y += (b.vy + b.pvy) * h; b.a += (b.w + b.pw) * h;
    const sp = b.vx * b.vx + b.vy * b.vy + 0.01 * b.w * b.w;
    if (sp < 0.0004 && b !== T.held) { b.sleepT += h; if (b.sleepT > 0.5) { b.sleep = true; b.vx = b.vy = b.w = 0; } }
    else {
      b.sleepT = 0;
      if (sp > 0.004) wakeNear(sim, b, 0.01);
    }
    // never leave the firebox
    b.x = clamp(b.x, -0.02, W + 0.02); b.y = clamp(b.y, -0.02, H + 0.02);
  }
}
function relV(c, nx, ny) {
  const a = c.a, b = c.b;
  let vx = b.vx - b.w * c.rby, vy = b.vy + b.w * c.rbx;
  if (a) { vx -= a.vx - a.w * c.ray; vy -= a.vy + a.w * c.rax; }
  if (c.kin) { vx -= c.kin.vx; vy -= c.kin.vy; }
  return vx * nx + vy * ny;
}
function applyImp(c, jx, jy) {
  const a = c.a, b = c.b;
  b.vx += jx * c.imb; b.vy += jy * c.imb; b.w += c.iib * (c.rbx * jy - c.rby * jx);
  if (a) { a.vx -= jx * c.ima; a.vy -= jy * c.ima; a.w -= c.iia * (c.rax * jy - c.ray * jx); }
}

// ---------------- gas ----------------
const id = (i, j) => i + j * NX;
function sampleCell(a, x, y) {   // bilinear at cell centres
  let fx = x / DX - 0.5, fy = y / DX - 0.5;
  fx = clamp(fx, 0, NX - 1.001); fy = clamp(fy, 0, NY - 1.001);
  const i = fx | 0, j = fy | 0, tx = fx - i, ty = fy - j, k = i + j * NX;
  return (a[k] * (1 - tx) + a[k + 1] * tx) * (1 - ty) + (a[k + NX] * (1 - tx) + a[k + NX + 1] * tx) * ty;
}
function sampleU(u, x, y) {
  let fx = x / DX, fy = y / DX - 0.5;
  fx = clamp(fx, 0, NX - 0.001); fy = clamp(fy, 0, NY - 1.001);
  const i = fx | 0, j = fy | 0, tx = fx - i, ty = fy - j, k = i + j * (NX + 1);
  return (u[k] * (1 - tx) + u[k + 1] * tx) * (1 - ty) + (u[k + NX + 1] * (1 - tx) + u[k + NX + 2] * tx) * ty;
}
function sampleV(v, x, y) {
  let fx = x / DX - 0.5, fy = y / DX;
  fx = clamp(fx, 0, NX - 1.001); fy = clamp(fy, 0, NY - 0.001);
  const i = fx | 0, j = fy | 0, tx = fx - i, ty = fy - j, k = i + j * NX;
  return (v[k] * (1 - tx) + v[k + 1] * tx) * (1 - ty) + (v[k + NX] * (1 - tx) + v[k + NX + 1] * tx) * ty;
}
const rhoGas = T => 353 / (T + K0);
const cellC = T => rhoGas(T) * CP_GAS * VC;

function rasterize(sim) {
  const F = sim.F, solid = F.solid;
  solid.set(F.grate);
  F.solidT.fill(0);
  for (let k = 0; k < solid.length; k++) if (solid[k]) { F.svx[k] = 0; F.svy[k] = 0; F.solidT[k] = sim.walls.floor[0].T; }
  F.por.fill(0);
  for (const b of sim.bodies) {
    if (!b.segs.length) continue;
    // In depth a log fills only a slice of the firebox and coals leave gaps, so gas passes around and
    // through them: only the heart of a thick piece is a hard wall, the rest of its outline is porous drag.
    const core = 0;
    axis(b, _B);
    const ext = b.hl + b.r;
    const i0 = Math.max(0, ((b.x - ext) / DX) | 0), i1 = Math.min(NX - 1, ((b.x + ext) / DX) | 0);
    const j0 = Math.max(0, ((b.y - ext) / DX) | 0), j1 = Math.min(NY - 1, ((b.y + ext) / DX) | 0);
    const c = Math.cos(b.a), s = Math.sin(b.a);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = (i + 0.5) * DX, y = (j + 0.5) * DX;
      const t = projT(x, y, _B[0], _B[1], _B[2], _B[3]);
      const qx = _B[0] + (_B[2] - _B[0]) * t, qy = _B[1] + (_B[3] - _B[1]) * t;
      const u = (x - b.x) * c + (y - b.y) * s;
      const k = clamp(((u + b.L / 2) / b.dl) | 0, 0, b.segs.length - 1);
      const sg = b.segs[k], rr = b.kind === 'coal' ? b.r : sg.r;
      const d2 = (x - qx) ** 2 + (y - qy) ** 2;
      if (d2 >= rr * rr) continue;
      const n = id(i, j);
      F.svx[n] = b.sleep ? 0 : b.vx - b.w * (y - b.y);
      F.svy[n] = b.sleep ? 0 : b.vy + b.w * (x - b.x);
      if (d2 < (rr * core) ** 2) { solid[n] = 1; F.solidT[n] = sg.Ts; }
      else F.por[n] = Math.max(F.por[n], b.kind === 'coal' ? 14 : 6 + 120 * rr);   // drag ∝ the share of the depth a log fills
    }
  }
  // which faces are fixed: walls, inlet, solid faces
  const { u, v, uFix, vFix } = F;
  for (let j = 0; j < NY; j++) for (let i = 0; i <= NX; i++) {
    const k = i + j * (NX + 1);
    if (i === 0 || i === NX) { uFix[k] = 1; u[k] = 0; continue; }
    const l = id(i - 1, j), r = id(i, j);
    if (solid[l] || solid[r]) { uFix[k] = 1; u[k] = solid[l] && solid[r] ? 0.5 * (F.svx[l] + F.svx[r]) : solid[l] ? F.svx[l] : F.svx[r]; }
    else uFix[k] = 0;
  }
  for (let j = 0; j <= NY; j++) for (let i = 0; i < NX; i++) {
    const k = i + j * NX, x = (i + 0.5) * DX;
    if (j === 0) { vFix[k] = 1; v[k] = (x > INLET[0] && x < INLET[1] && !solid[id(i, 0)]) ? F.vin : 0; continue; }
    if (j === NY) { const out = x > OUTLET[0] && x < OUTLET[1]; vFix[k] = out ? 0 : 1; if (!out) v[k] = 0; continue; }
    const d = id(i, j - 1), up = id(i, j);
    if (solid[d] || solid[up]) { vFix[k] = 1; v[k] = solid[d] && solid[up] ? 0.5 * (F.svy[d] + F.svy[up]) : solid[d] ? F.svy[d] : F.svy[up]; }
    else vFix[k] = 0;
  }
}

function project(F, dt) {
  const { u, v, uFix, vFix, p, div, solid } = F;
  const scale = DX / dt;
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const k = id(i, j);
    if (solid[k]) { div[k] = 0; p[k] = 0; continue; }
    p[k] *= 0.97;   // warm start; the decay stops sealed pockets (no outlet) from drifting
    div[k] = (u[i + 1 + j * (NX + 1)] - u[i + j * (NX + 1)] + v[k + NX] - v[k]) * scale;
  }
  for (let it = 0; it < 36; it++) {
    for (let parity = 0; parity < 2; parity++) {
      for (let j = 0; j < NY; j++) for (let i = (j + parity) & 1; i < NX; i += 2) {
        const k = id(i, j);
        if (solid[k]) continue;
        let sum = 0, cnt = 0;
        if (!uFix[i + j * (NX + 1)]) { sum += p[k - 1]; cnt++; }
        if (!uFix[i + 1 + j * (NX + 1)]) { sum += p[k + 1]; cnt++; }
        if (!vFix[k]) { sum += p[k - NX]; cnt++; }
        if (!vFix[k + NX]) { if (j < NY - 1) sum += p[k + NX]; cnt++; }   // top outlet: p = 0 outside
        if (cnt) p[k] = clamp(p[k] + 1.75 * ((sum - div[k]) / cnt - p[k]), -500, 500);
      }
    }
  }
  const g = dt / DX;
  for (let j = 0; j < NY; j++) for (let i = 1; i < NX; i++) {
    const k = i + j * (NX + 1);
    if (!uFix[k]) u[k] = clamp(u[k] - (p[id(i, j)] - p[id(i - 1, j)]) / scale, -4, 4);
  }
  for (let j = 1; j <= NY; j++) for (let i = 0; i < NX; i++) {
    const k = i + j * NX;
    if (!vFix[k]) v[k] = clamp(v[k] - ((j < NY ? p[k] : 0) - p[k - NX]) / scale, -4, 4);
  }
  void g;
}

function advect(sim, dt) {
  const F = sim.F, { u, v, u2, v2, uFix, vFix } = F;
  const vel = (x, y) => [sampleU(u, x, y), sampleV(v, x, y)];
  for (let j = 0; j < NY; j++) for (let i = 0; i <= NX; i++) {
    const k = i + j * (NX + 1);
    if (uFix[k]) { u2[k] = u[k]; continue; }
    const x = i * DX, y = (j + 0.5) * DX;
    const [a, b] = vel(x, y);
    const xm = x - 0.5 * dt * a, ym = y - 0.5 * dt * b;
    u2[k] = sampleU(u, x - dt * sampleU(u, xm, ym), y - dt * sampleV(v, xm, ym));
  }
  for (let j = 0; j <= NY; j++) for (let i = 0; i < NX; i++) {
    const k = i + j * NX;
    if (vFix[k]) { v2[k] = v[k]; continue; }
    const x = (i + 0.5) * DX, y = j * DX;
    const [a, b] = vel(x, y);
    const xm = x - 0.5 * dt * a, ym = y - 0.5 * dt * b;
    v2[k] = sampleV(v, x - dt * sampleU(u, xm, ym), y - dt * sampleV(v, xm, ym));
  }
  // scalars; solid cells first take their neighbours' values so nothing leaks out of logs
  const { T, f, o, s, T2, f2, o2, s2, solid, solidT } = F;
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const k = id(i, j);
    if (!solid[k]) continue;
    let n = 0, fo = 0, ff = 0;
    const nb = [i > 0 ? k - 1 : -1, i < NX - 1 ? k + 1 : -1, j > 0 ? k - NX : -1, j < NY - 1 ? k + NX : -1];
    for (const q of nb) if (q >= 0 && !solid[q]) { n++; fo += o[q]; ff += f[q]; }
    o[k] = n ? fo / n : 0.3; f[k] = n ? ff / n : 0; s[k] = 0; T[k] = solidT[k] || T[k];
  }
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const k = id(i, j);
    if (solid[k]) { T2[k] = T[k]; f2[k] = 0; o2[k] = o[k]; s2[k] = 0; continue; }
    const x = (i + 0.5) * DX, y = (j + 0.5) * DX;
    const a = 0.5 * (u[i + j * (NX + 1)] + u[i + 1 + j * (NX + 1)]), b = 0.5 * (v[k] + v[k + NX]);
    const xm = x - 0.5 * dt * a, ym = y - 0.5 * dt * b;
    const bx = x - dt * sampleU(u, xm, ym), by = y - dt * sampleV(v, xm, ym);
    T2[k] = sampleCell(T, bx, by); f2[k] = sampleCell(f, bx, by); o2[k] = sampleCell(o, bx, by); s2[k] = sampleCell(s, bx, by);
    if (by < 0.5 * DX && bx > INLET[0] && bx < INLET[1]) {   // fresh room air drawn in under the grate
      const w = clamp((0.5 * DX - by) / DX, 0, 1);
      T2[k] += (T_ROOM - T2[k]) * w; f2[k] *= 1 - w; o2[k] += (1 - o2[k]) * w; s2[k] *= 1 - w;
    }
  }
  F.u = u2; F.u2 = u; F.v = v2; F.v2 = v;
  F.T = T2; F.T2 = T; F.f = f2; F.f2 = f; F.o = o2; F.o2 = o; F.s = s2; F.s2 = s;
}

function gasForces(sim, dt) {
  const F = sim.F, { u, v, T, s, solid, curl, uFix, vFix } = F;
  // buoyancy on vertical faces
  for (let j = 1; j < NY; j++) for (let i = 0; i < NX; i++) {
    const k = i + j * NX;
    if (vFix[k]) continue;
    const Tf = 0.5 * (T[k] + T[k - NX]);
    v[k] += dt * (G * (Tf - T_ROOM) / (Tf + K0) - 30 * (s[k] + s[k - NX]));
  }
  // vorticity confinement keeps the flame licking and curling
  for (let j = 1; j < NY - 1; j++) for (let i = 1; i < NX - 1; i++) {
    const k = id(i, j);
    const dvdx = (v[k + 1] + v[k + 1 + NX] - v[k - 1] - v[k - 1 + NX]) * 0.25;
    const dudy = (u[i + (j + 1) * (NX + 1)] + u[i + 1 + (j + 1) * (NX + 1)] - u[i + (j - 1) * (NX + 1)] - u[i + 1 + (j - 1) * (NX + 1)]) * 0.25;
    curl[k] = (dvdx - dudy) / DX;
  }
  const eps = 0.9 * DX;
  for (let j = 2; j < NY - 2; j++) for (let i = 2; i < NX - 2; i++) {
    const k = id(i, j);
    if (solid[k]) continue;
    const gx = (Math.abs(curl[k + 1]) - Math.abs(curl[k - 1])) * 0.5, gy = (Math.abs(curl[k + NX]) - Math.abs(curl[k - NX])) * 0.5;
    const l = Math.hypot(gx, gy) + 1e-6;
    const heat = clamp((T[k] - 150) / 600, 0, 1);
    const fx = eps * (gy / l) * curl[k] * heat, fy = -eps * (gx / l) * curl[k] * heat;
    const ku = i + j * (NX + 1);
    if (!uFix[ku]) u[ku] += 0.5 * dt * fx;
    if (!uFix[ku + 1]) u[ku + 1] += 0.5 * dt * fx;
    if (!vFix[k]) v[k] += 0.5 * dt * fy;
    if (!vFix[k + NX]) v[k + NX] += 0.5 * dt * fy;
  }
  // flicker: small random pushes where the gas is hot
  for (let n = 0; n < 6; n++) {
    const i = 2 + ((Math.random() * (NX - 4)) | 0), j = 2 + ((Math.random() * (NY - 4)) | 0);
    const k = id(i, j);
    if (T[k] < 300) continue;
    const a = (Math.random() - 0.5) * 2.5 * dt * 60;
    for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
      const ku = i + di + (j + dj) * (NX + 1);
      if (!uFix[ku]) u[ku] += a * 0.04 * Math.exp(-(di * di + dj * dj) / 2);
    }
  }
  // drag inside porous wood and coal beds pulls the gas toward the solid's own motion
  const por = F.por;
  for (let j = 0; j < NY; j++) for (let i = 1; i < NX; i++) {
    const a = por[id(i - 1, j)], b = por[id(i, j)];
    if (!a && !b) continue;
    const ku = i + j * (NX + 1);
    if (!uFix[ku]) u[ku] *= Math.exp(-(a + b) * 0.5 * dt);
  }
  for (let j = 1; j < NY; j++) for (let i = 0; i < NX; i++) {
    const a = por[id(i, j - 1)], b = por[id(i, j)];
    if (!a && !b) continue;
    const kv = i + j * NX;
    if (!vFix[kv]) v[kv] *= Math.exp(-(a + b) * 0.5 * dt);
  }
  // faint viscosity at the walls
  for (let j = 0; j < NY; j++) { const k = 1 + j * (NX + 1), k2 = NX - 1 + j * (NX + 1); u[k] *= 0.98; u[k2] *= 0.98; }
}

function gasChemistry(sim, dt) {
  const F = sim.F, { T, f, o, s, solid, react, emit } = F, P = sim.walls.back;
  const sW = sim.walls;
  let hrr = 0, sumT = 0, nT = 0;
  const Tfront = sim.doorOpen ? T_ROOM : sim.glass.T;
  let qGlass = 0;
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const k = id(i, j);
    if (solid[k]) { react[k] = 0; emit[k] = 0; continue; }
    let Tk = T[k];
    const C = cellC(Tk);
    // wood gas burning: diffusion flame, Arrhenius-limited at low temperature, oxygen-limited when rich
    let rr = 0;
    if (f[k] > 1e-7 && o[k] > 1e-4) {
      // a hot surface (glowing char, a match) lights the gas in its boundary layer: piloted ignition
      const Tr = Math.max(Tk, F.surfT[k] * 0.95);
      const kk = 2.5e6 * Math.exp(-10800 / (Tr + K0));
      let df = f[k] * (1 - Math.exp(-kk * o[k] * dt));
      df = Math.min(df, o[k] / O2_PER_FUEL);
      if (df > 0) {
        const rich = f[k] / (f[k] + o[k] / O2_PER_FUEL);
        f[k] -= df; o[k] -= df * O2_PER_FUEL;
        const q = df * rhoGas(Tk) * VC * H_VOL;
        Tk += q / C; hrr += q / dt; rr = q / dt;
        s[k] += df * (0.004 + 0.05 * rich * rich);
      }
    }
    react[k] = rr;
    // soot burns away in hot, oxygen-rich gas
    if (s[k] > 0) s[k] *= Math.exp(-dt * (0.35 + 9 * o[k] * clamp((Tk - 650) / 400, 0, 1)));
    // radiation from soot and hot gas
    const kap = 900 * s[k] + 0.03;
    const Pw = 4 * kap * SIG * ((Tk + K0) ** 4 - (T_ROOM + K0) ** 4) * VC;
    let dE = Math.min(Pw * dt, 0.35 * (Tk - T_ROOM) * C);
    if (dE > 0) {
      Tk -= dE / C;
      const c = Math.min(sim.CX - 1, (i * sim.CX / NX) | 0) + Math.min(sim.CY - 1, (j * sim.CY / NY) | 0) * sim.CX;
      sim.emitC[c] += dE; sim.emitCx[c] += dE * (i + 0.5) * DX; sim.emitCy[c] += dE * (j + 0.5) * DX;
    }
    emit[k] = dE / dt;
    // convection to the firebrick behind and the glass or open door in front
    const p = P[sim.cellPatch[k]];
    const hb = 7, hf = sim.doorOpen ? 3 : 7;
    let q1 = hb * DX * DX * (Tk - p.T) * dt, q2 = hf * DX * DX * (Tk - Tfront) * dt;
    Tk -= (q1 + q2) / C; p.q += q1 * TS; qGlass += q2;
    if (i === 0 || i === NX - 1 || j === 0 || j === NY - 1) {
      const wp = i === 0 ? sW.left[(j * 8 / NY) | 0] : i === NX - 1 ? sW.right[(j * 8 / NY) | 0] : j === 0 ? sW.floor[(i * 8 / NX) | 0] : sW.top[(i * 8 / NX) | 0];
      const q3 = 10 * DX * DEPTH * (Tk - wp.T) * dt;
      Tk -= q3 / C; wp.q += q3 * TS;
    }
    T[k] = clamp(Tk, -10, 2100);
    if (f[k] < 0) f[k] = 0;
    o[k] = clamp(o[k], 0, 1);
    if (j > NY * 0.5) { sumT += Tk; nT++; }
  }
  if (!sim.doorOpen) sim.glass.q += qGlass * TS;
  sim.stats.hrrGas = hrr;
  sim.stats.meanT = nT ? sumT / nT : T_ROOM;
}

// heat, wood gas and oxygen exchanged between each segment and the gas cells around it
function couple(sim, dt) {
  const F = sim.F, { T, f, o, solid, u, v } = F;
  F.surfT.fill(0);
  // Flames are finer than the grid, so their reach is taken from the Heskestad correlation:
  // L = 0.235 Q^(2/5) - 1.02 D. Anything inside a flame's plume is bathed in it.
  const flames = [];
  for (const b of sim.bodies) for (const sg of b.segs) if (sg.flame) flames.push(sg);
  // pilot flames that are not wood: a struck match (~80 W) and firelighters (paraffin, ~0.9 kW)
  const pilots = [];
  const M = sim.match;
  if (M && M.life > 0) pilots.push({ x: M.x, y: M.y, Q: 0.08, tongue: 5, touch: true });
  for (const b of sim.bodies) if (b.kind === 'lighter' && b.life > 0) pilots.push({ x: b.x, y: b.y + b.r, Q: 0.9 * Math.min(1, b.life / 30), tongue: 9, body: b });
  for (const P of pilots) flames.push({ wx: P.x, wy: P.y, r: 0.01, vig: 1, vol: P.Q * 1000 / H_VOL, body: P.body || P, pilot: true });
  for (const fl of flames) {
    const Q = fl.vol * H_VOL / 1000;
    const L = Math.max(0.02, 0.235 * Math.pow(Q, 0.4) - 1.02 * 2 * fl.r);
    fl.flameL = L;
    for (const b of sim.bodies) for (const sg of b.segs) {
      if (sg === fl || sg.body === fl.body) continue;
      const dy = sg.wy - sg.r - fl.wy;
      if (dy < -fl.r - 0.004 || dy > L) continue;
      const dx = Math.abs(sg.wx - fl.wx) - sg.r;
      if (dx > fl.r + 0.012 + 0.2 * Math.max(dy, 0)) continue;
      sg.lickN = Math.max(sg.lickN || 0, fl.vig * 0.85 * (1 - Math.max(dy, 0) / L));
    }
  }
  for (const b of sim.bodies) for (const sg of b.segs) { sg.body = b; sg.lick = sg.lickN || 0; sg.lickN = 0; sg.inMatch = 0; }
  for (const P of pilots) {
    const i = clamp((P.x / DX) | 0, 0, NX - 1), j = clamp((P.y / DX) | 0, 0, NY - 1);
    let kk = id(i, j), jj = j;
    while (solid[kk] && jj < NY - 1) kk = id(i, ++jj);
    const rho = rhoGas(T[kk]);
    const fuel = P.Q * 1000 / H_VOL;
    for (let di = -1; di <= 1; di++) if (i + di >= 0 && i + di < NX) f[kk + di] = Math.min(1, f[kk + di] + fuel / 3 * dt / (rho * VC));
    // the visible tongue: cells of burning gas that will light any wood gas they meet
    for (let dj = 0; dj < P.tongue; dj++) for (let di = -1; di <= 1; di++) {
      const ii = i + di, j2 = jj + dj;
      if (ii < 0 || ii >= NX || j2 >= NY) continue;
      const q = id(ii, j2), Tt = 1150 - 450 * dj / P.tongue - (di ? 250 : 0);
      if (F.surfT[q] < Tt) F.surfT[q] = Tt;
      if (T[q] < Tt * 0.8) T[q] = Tt * 0.8;
    }
    if (!P.touch) continue;
    // a match flame is finer than the grid: whatever is in its tongue (a centimetre wide, three tall)
    // is wrapped in it directly
    for (const b of sim.bodies) {
      const c = Math.cos(b.a);
      for (const sg of b.segs) {
        const dx = sg.wx - P.x, dy = sg.wy - P.y;
        const ex = Math.abs(dx * c + dy * Math.sin(b.a)) - b.dl / 2;
        if (ex > 0.008 || dy < -0.006 - sg.r || dy > 0.035 + sg.r || Math.abs(dx) > 0.01 + sg.r + Math.abs(c) * b.dl / 2) continue;
        const cover = ex < -0.004 ? 1 : 0.8;
        const hot = dy < 0.02 ? 1 : 1 - (dy - 0.02) / 0.02;
        sg.inMatch = Math.max(sg.inMatch, cover * hot);
      }
    }
  }
  const out = [];
  for (const b of sim.bodies) {
    const c = Math.cos(b.a), s = Math.sin(b.a), nx = -s, ny = c;
    const n = b.segs.length;
    for (let k = 0; k < n; k++) {
      const sg = b.segs[k];
      const [x, y] = segWorld(b, k);
      sg.wx = x; sg.wy = y;
      const off = sg.r + DX * 0.75;
      out.length = 0;
      if (b.kind === 'coal') {
        out.push(x, y + off, x - off, y, x + off, y, x, y - off);
      } else {
        out.push(x + nx * off, y + ny * off, x - nx * off, y - ny * off);
        if (k === 0) out.push(x - c * (b.dl / 2 + DX * 0.75), y - s * (b.dl / 2 + DX * 0.75));
        if (k === n - 1) out.push(x + c * (b.dl / 2 + DX * 0.75), y + s * (b.dl / 2 + DX * 0.75));
      }
      const cells = [];
      for (let q = 0; q < out.length; q += 2) {
        const i = (out[q] / DX) | 0, j = (out[q + 1] / DX) | 0;
        if (i < 0 || j < 0 || i >= NX || j >= NY) continue;
        const kk = id(i, j);
        if (!solid[kk]) cells.push(kk);
      }
      if (!cells.length) {   // buried in the pile: find the gas above it
        let i = clamp((x / DX) | 0, 0, NX - 1), j = clamp(((y + sg.r) / DX) | 0, 0, NY - 1);
        while (j < NY - 1 && solid[id(i, j)]) j++;
        if (!solid[id(i, j)]) cells.push(id(i, j));
        sg.buried = true;
      } else sg.buried = false;
      const np = cells.length;
      if (!np) continue;
      let oa = 0, ta = 0, ua = 0;
      const Ap = sg.A / np;
      for (const kk of cells) {
        const i = kk % NX, j = (kk / NX) | 0;
        const sp = Math.hypot(0.5 * (u[i + j * (NX + 1)] + u[i + 1 + j * (NX + 1)]), 0.5 * (v[kk] + v[kk + NX]));
        const Tg = T[kk], Cg = cellC(Tg);
        // a flame drives its own ~1 m/s buoyant flow over the surface, finer than the grid resolves
        // thin: how completely a small flame wraps this piece (1 for twigs and kindling, 0 for logs)
        const thin = clamp((0.02 - sg.r) / 0.01, 0, 1);
        const spE = Math.max(sp, (sg.flame ? 0.8 : 0.6 * (sg.lick || 0)) * thin);
        const h = (9 + 22 * Math.sqrt(spE)) * clamp(Math.sqrt(0.02 / (2 * sg.r)), 0.7, 2.5);   // thin sticks shed and take heat far faster
        // an attached flame wraps the surface in its own envelope at near flame temperature from the moment it
        // lights; stronger gassing thickens it only a little, and a lack of oxygen cools it
        // On a log the flame stands off a thick boundary layer and its feedback grows with the gassing.
        const env = thin * (0.75 + 0.25 * sg.vig) + (1 - thin) * sg.vig;
        let Te = sg.flame ? Math.max(Tg, Tg + (1200 - Tg) * env * clamp(sg.o / 0.12, 0.3, 1)) : Tg;
        if (sg.inMatch) Te = Math.max(Te, Tg + (1300 - Tg) * sg.inMatch);
        if (sg.lick) Te = Math.max(Te, Tg + (1150 - Tg) * sg.lick);
        const hm = sg.inMatch ? 1 + 0.7 * sg.inMatch : 1;   // the match flame's jet
        let E = h * hm * Ap * (Te - sg.Ts) * dt;
        const lim = 0.45 * Math.abs(Te - sg.Ts) * Cg;
        if (Math.abs(E) > lim) E = Math.sign(E) * lim;
        T[kk] -= E / Cg; sg.q += E * TS; if (sim.dbg) sg.dC = (sg.dC || 0) + E * TS;
        const rho = rhoGas(Tg);
        f[kk] = Math.min(1, f[kk] + sg.vol * dt / np / (rho * VC));
        T[kk] += sg.cox * H_CHAR_G * dt / np / Cg;
        o[kk] = Math.max(0, o[kk] - sg.cox * (16 / 12 + 16 / 12) * dt / np / (rho * VC * 0.23));
        oa += o[kk]; ta += Tg; ua += sp;
        if (sg.Ts > F.surfT[kk] && !(sg.flame)) F.surfT[kk] = sg.Ts;
      }
      // a buried segment gets only the air that seeps through the pile
      sg.o = (oa / np) * (sg.buried ? 0.25 : 1); sg.tg = ta / np; sg.ug = ua / np;
      // Attached flame. Wood gas lights when the flux of gas off the surface is above the critical
      // (~2.5 g/m²·s) and something lights it: a match, burning gas, a flaming neighbour, or a
      // surface hot enough to ignite its own boundary layer. It goes out when the flux falls or air runs out.
      const flux = sg.vol / Math.max(sg.A, 1e-6);
      sg.vig = clamp(flux / 0.008, 0, 1);
      if (sg.flame) {
        if (flux < 0.0016 || sg.o < 0.06) sg.flame = false;
      } else if (flux > 0.0025 && sg.o > 0.1) {
        let pilot = sg.Ts > 560 || sg.lick > 0.3 || (k > 0 && b.segs[k - 1].flame) || (k < n - 1 && b.segs[k + 1].flame);
        for (const kk of cells) if (F.surfT[kk] > 650 || F.react[kk] > 12) pilot = true;
        if (pilot) { sg.flame = true; sim.events.push({ type: 'catch', x, y }); }
      }
      if (sg.flame) {
        for (const kk of cells) if (F.surfT[kk] < 1000) F.surfT[kk] = 1000;
        // the flame is finer than the gas grid: its heat back to its own surface, and to the
        // neighbouring segments it licks (strongly up a slope, weakly sideways, barely downward)
        const vig = sg.vig;
        for (const nk of [k - 1, k + 1]) {
          if (nk < 0 || nk >= n) continue;
          const nb = b.segs[nk], up = (segWorld(b, nk)[1] - y) / b.dl;   // +1 straight up, -1 straight down
          const th = clamp((0.02 - nb.r) / 0.01, 0, 1);
          nb.lickN = Math.max(nb.lickN || 0, (th * (0.55 + 0.45 * vig) + (1 - th) * vig) * clamp(0.7 + 0.3 * up, 0.12, 1));
        }
      }
      if (sg.Ts > F.surfT[cells[0]]) F.surfT[cells[0]] = sg.Ts;
    }
  }
}

// turbulent mixing: oxygen reaches the wood gas from the sides of a flame, heat spreads
function diffuse(F, a, alpha) {
  const { solid, T2: tmp } = F;
  tmp.set(a);
  for (let j = 1; j < NY - 1; j++) for (let i = 1; i < NX - 1; i++) {
    const k = id(i, j);
    if (solid[k]) continue;
    let sum = 0, n = 0;
    if (!solid[k - 1]) { sum += tmp[k - 1]; n++; }
    if (!solid[k + 1]) { sum += tmp[k + 1]; n++; }
    if (!solid[k - NX]) { sum += tmp[k - NX]; n++; }
    if (!solid[k + NX]) { sum += tmp[k + NX]; n++; }
    if (n) a[k] += alpha * (sum - n * tmp[k]);
  }
}

function gasStep(sim, dt) {
  const F = sim.F;
  // stack effect: the hotter the firebox, the harder it pulls air in under the grate
  const dTm = Math.max(0, sim.stats.meanT - T_ROOM);
  F.vin = sim.air * (0.012 + 0.07 * Math.sqrt(dTm / 600)) * (sim.doorOpen ? 1.35 : 1);
  sim.stats.draft = F.vin;
  rasterize(sim);
  couple(sim, dt);
  advect(sim, dt);
  const mix = Math.min(0.2, 4e-4 * dt / (DX * DX));
  diffuse(F, F.f, mix); diffuse(F, F.o, mix); diffuse(F, F.s, mix * 0.5); diffuse(F, F.T, mix * 0.5);
  rasterize(sim);       // re-impose walls and moving solids on the advected faces
  gasForces(sim, dt);
  project(F, dt);
  gasChemistry(sim, dt);
}

// ---------------- solid thermochemistry ----------------
const _grid = new Map();
function thermalStep(sim, dtR) {
  const dt = dtR * TS;
  const els = [];
  for (const b of sim.bodies) for (let k = 0; k < b.segs.length; k++) {
    const s = b.segs[k];
    els.push(s); s.body = b; s.F = 0;
  }
  // neighbours by a coarse hash
  _grid.clear();
  const CS = 0.1;
  for (let n = 0; n < els.length; n++) {
    const s = els[n], key = ((s.wx / CS) | 0) + ((s.wy / CS) | 0) * 64;
    let a = _grid.get(key); if (!a) _grid.set(key, a = []); a.push(n);
  }
  const pairs = [];
  for (let n = 0; n < els.length; n++) {
    const s = els[n], gx = (s.wx / CS) | 0, gy = (s.wy / CS) | 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const a = _grid.get(gx + dx + (gy + dy) * 64);
      if (!a) continue;
      for (const m of a) {
        if (m <= n) continue;
        const t = els[m];
        if (t.body === s.body && Math.abs(s.body.segs.indexOf(s) - t.body.segs.indexOf(t)) <= 1) continue;
        const d2 = (s.wx - t.wx) ** 2 + (s.wy - t.wy) ** 2;
        if (d2 > 0.25 * 0.25) continue;
        const dm = Math.max(Math.sqrt(d2), s.r + t.r, 0.008);
        const S = VF * s.A * t.A / (Math.PI * dm * dm);
        s.F += S / s.A; t.F += S / t.A;
        pairs.push(s, t, S);
      }
    }
  }
  // radiation between pieces (reciprocal, capped so no piece sees more than FMAX of neighbours)
  for (let p = 0; p < pairs.length; p += 3) {
    const s = pairs[p], t = pairs[p + 1];
    const lam = Math.min(1, FMAX / Math.max(s.F, 1e-9), FMAX / Math.max(t.F, 1e-9));
    const Q = EPS * SIG * pairs[p + 2] * lam * (T4(s.Ts) - T4(t.Ts)) * dt;
    s.q -= Q; t.q += Q;
    if (sim.dbg) { s.dN = (s.dN || 0) - Q; t.dN = (t.dN || 0) + Q; }
  }
  // radiation to the firebrick and out through the front
  const Wl = sim.walls, Tfront = sim.doorOpen ? T_ROOM : sim.glass.T;
  for (const p of Wl.back) p.cover = 0;
  let radOut = 0;
  for (const s of els) {
    const fn = Math.min(1.8 * s.F, FMAX), rest = 1 - fn;   // the bed and the stack continue in depth, so in-plane neighbours stand for as many behind and in front
    const x = s.wx, y = s.wy;
    const bi = clamp((x / W * Wl.BXN) | 0, 0, Wl.BXN - 1), bj = clamp((y / H * Wl.BYN) | 0, 0, Wl.BYN - 1);
    const back = Wl.back[bi + bj * Wl.BXN];
    const wl = 1 / (x + 0.04), wr = 1 / (W - x + 0.04), wf = 1 / (y + 0.04), wt = 1 / (H - y + 0.04), ws = wl + wr + wf + wt;
    const side = 0.34;
    const targets = [
      [back, 0.33], [null, 0.33],
      [Wl.left[bj], side * wl / ws], [Wl.right[bj], side * wr / ws], [Wl.floor[bi], side * wf / ws], [Wl.top[bi], side * wt / ws],
    ];
    const e4 = T4(s.Ts);
    for (const [pt, w] of targets) {
      const Tt = pt ? pt.T : Tfront;
      const Q = EPS * SIG * s.A * rest * w * (e4 - T4(Tt)) * dt;
      s.q -= Q; if (sim.dbg) s.dW = (s.dW || 0) - Q;
      if (pt) pt.q += Q; else { radOut += Q / dt; if (!sim.doorOpen) sim.glass.q += Q * 0.6; }
    }
    back.cover += s.A / Math.PI / back.A;
  }
  // flame radiation (accumulated by the gas since the last step) lands on nearby pieces and walls
  for (let c = 0; c < sim.emitC.length; c++) {
    const E = sim.emitC[c]; if (E <= 0) continue;
    const cx = sim.emitCx[c] / E, cy = sim.emitCy[c] / E;
    let tot = 0;
    const hits = [];
    for (const s of els) {
      const d2 = Math.max((s.wx - cx) ** 2 + (s.wy - cy) ** 2, 0.0004 + s.r * s.r);
      if (d2 > 0.09) continue;
      const share = (s.A / Math.PI) / (4 * Math.PI * d2);
      hits.push(s, share); tot += share;
    }
    const sc = tot > 0.55 ? 0.55 / tot : 1;
    for (let h = 0; h < hits.length; h += 2) { hits[h].q += E * hits[h + 1] * sc * TS; if (sim.dbg) hits[h].dF = (hits[h].dF || 0) + E * hits[h + 1] * sc * TS; }
    const left = E * (1 - tot * sc);
    const bi = clamp((cx / W * Wl.BXN) | 0, 0, Wl.BXN - 1), bj = clamp((cy / H * Wl.BYN) | 0, 0, Wl.BYN - 1);
    Wl.back[bi + bj * Wl.BXN].q += left * 0.4 * TS;
    radOut += left * 0.45 / dtR;
  }
  sim.emitC.fill(0); sim.emitCx.fill(0); sim.emitCy.fill(0);

  // per segment: heat, drying, pyrolysis, char burning
  let steam = 0, pyro = 0, coalGlow = 0, vol = 0;
  const exch = (Ta, Tb, Ca, Cb, G) => {   // exact two-node conduction over dt; returns energy moved a → b
    const k = 1 - Math.exp(-G * dt * (1 / Ca + 1 / Cb));
    return (Ta - Tb) * k * Ca * Cb / (Ca + Cb);
  };
  for (const s of els) {
    const b = s.body;
    const isCoal = b.kind === 'coal';
    // three layers: the char surface, the wood just under it where pyrolysis happens, and the core
    const Csf = s.ch * C_C + s.ash * C_ASH + s.A * SKIN * RHO_W * C_W;
    const Cp = s.ws * C_W + s.mos * C_H2O + 1e-5;
    const Cc = s.wc * C_W + s.moc * C_H2O + 1e-5;
    const dws = s.ws * (1 - Math.exp(-pyroK(isCoal ? s.Ts : s.Tp) * dt));
    const dwc = s.wc * (1 - Math.exp(-pyroK(isCoal ? s.Ts : s.Tc) * dt));
    // char oxidation at the surface: kinetics or oxygen diffusion, whichever is slower
    const TK = s.Ts + K0;
    const charA = isCoal ? s.A : s.A * Math.min(1, s.ch / (s.A * 0.0025 * RHO_C + 1e-9));
    const rk = CHAR_A * Math.exp(-CHAR_E / TK);
    const hm = 0.007 + 0.05 * Math.sqrt(Math.min(s.ug, 2));   // Sh = 2 + 0.6 Re^½ Sc^⅓
    const rd = hm * 0.23 * (353 / ((TK + s.tg + K0) / 2)) * 0.75;
    const rr = s.o * rk * rd / (rk + rd + 1e-12);
    const dch = Math.min(s.ch * 0.5, charA * rr * dt);
    let Ts, Tp, Tc;
    if (isCoal) {   // a coal is small enough to be one lump
      const C = Csf + Cp + Cc;
      Ts = Tp = Tc = s.Ts + (s.q + dch * H_CHAR_S - (dws + dwc) * H_PYRO) / C;
    } else {
      Ts = s.Ts + (s.q + dch * H_CHAR_S) / Csf;
      Tp = s.Tp - dws * H_PYRO / Cp;
      Tc = s.Tc - dwc * H_PYRO / Cc;
      // conduction inward through the char layer (pores radiate when hot), then into the core
      const tch = s.ch / (RHO_C * s.A);
      const kch = 0.09 + 2.3e-10 * TK * TK * TK;
      const d = Math.min(s.r, SHELL);
      const G1 = s.A / (tch / kch + 0.5 * d / K_WOOD + 1e-4);
      const G2 = K_WOOD * s.A / Math.max(0.5 * s.r, 0.002);
      let E = exch(Ts, Tp, Csf, Cp, G1); Ts -= E / Csf; Tp += E / Cp;
      E = exch(Tp, Tc, Cp, Cc, G2); Tp -= E / Cp; Tc += E / Cc;
    }
    if (sim.dbg) s.dX = (s.dX || 0) + dch * H_CHAR_S;
    s.q = 0;
    // drying holds wood at 100 °C until its water has boiled off
    let ev = 0;
    if (isCoal) {
      if (Ts > 100 && s.mos + s.moc > 0) { const C = Csf + Cp + Cc, e = Math.min(s.mos + s.moc, (Ts - 100) * C / LV); s.mos = Math.max(0, s.mos + s.moc - e); s.moc = 0; Ts = Tp = Tc = Ts - e * LV / C; ev += e; }
    } else {
      if (Tp > 100 && s.mos > 0) { const e = Math.min(s.mos, (Tp - 100) * Cp / LV); s.mos -= e; Tp -= e * LV / Cp; ev += e; s.crack += e * 0.3; }
      if (Tc > 100 && s.moc > 0) { const e = Math.min(s.moc, (Tc - 100) * Cc / LV); s.moc -= e; Tc -= e * LV / Cc; ev += e; s.crack += e; }
    }
    s.Ts = clamp(Ts, -10, 1500); s.Tp = clamp(Tp, -10, 1500); s.Tc = clamp(Tc, -10, 1500);
    s.steam = ev / dt;
    // masses
    s.ws -= dws; s.wc -= dwc;
    s.ch += Y_CHAR * (dws + dwc) - dch;
    s.ash += dch * 0.035;
    s.vol = (1 - Y_CHAR) * (dws + dwc) / dt;          // physical rate: the gas runs in real time
    s.cox = dch / dt;
    steam += s.steam; pyro += s.vol; vol += s.vol;
    // the pyrolysis zone moves inward as its wood turns to char
    if (!isCoal && s.wc > 0) {
      const target = shellFrac(Math.max(s.r, 1e-4)) * (s.ws + s.wc);
      if (s.ws < target) {
        const mv = Math.min(s.wc, (target - s.ws) * (1 - Math.exp(-dt / 6)));
        const mo = s.moc * mv / s.wc;
        const Cm = mv * C_W + mo * C_H2O;
        const Cpn = s.ws * C_W + s.mos * C_H2O;
        s.Tp = (s.Tp * Cpn + s.Tc * Cm) / (Cpn + Cm + 1e-9);
        s.ws += mv; s.wc -= mv; s.mos += mo; s.moc -= mo;
      }
    }
    if (isCoal) coalGlow += s.A * Math.max(0, T4(s.Ts) - T4(400));
  }
  sim.stats.steam = steam; sim.stats.pyro = pyro;
  sim.stats.rad = radOut; sim.stats.coalGlow = coalGlow * SIG;

  // firebrick: radiation in, a little conduction out through the stove body, and patches warming each other
  for (const p of Wl.all) {
    const C = p.C;
    let q = p.q; p.q = 0;
    q -= 4 * p.A * (p.T - T_ROOM) * dt;
    if (p.kind === 'back') q -= EPS * SIG * p.A * 0.55 * Math.max(0, 1 - Math.min(p.cover, 0.9)) * (T4(p.T) - T4(Tfront)) * dt;
    else q -= EPS * SIG * p.A * 0.3 * (T4(p.T) - T4(Tfront)) * dt;
    p.T += q / C;
  }
  if (!sim.doorOpen) {
    const g = sim.glass;
    g.T += (g.q - (12 * 0.2 * (g.T - T_ROOM) + EPS * SIG * 0.2 * (T4(g.T) - T4(T_ROOM))) * dt) / 2500;
    g.q = 0;
  } else sim.glass.T += (T_ROOM - sim.glass.T) * (1 - Math.exp(-dt / 60));

  structural(sim, dt);
}

// burnt-through pieces break, burnt-away ends fall off as coals, coals that are spent become ash
function structural(sim, dt) {
  const list = sim.bodies.slice();
  let ncoal = 0;
  for (const b of list) {
    if (!sim.bodies.includes(b)) continue;
    b.age += dt;
    if (b.kind === 'lighter') { b.life -= dt; if (b.life <= 0) removeBody(sim, b); continue; }
    if (b.kind === 'coal') {
      ncoal++;
      const s = b.segs[0];
      updateGeometry(b);
      if (segMassSolid(s) < 1.2e-4) { sim.ashLevel += (s.ash + s.ch) * 3e-3; removeBody(sim, b); }
      continue;
    }
    // shed glowing chunks of thick char now and then
    for (let k = 0; k < b.segs.length; k++) {
      const s = b.segs[k];
      if (s.r > 0.01 && s.ch > s.A * 0.009 * RHO_C && s.Ts > 550 && Math.random() < dt * 0.004 * s.dl / 0.03) {
        const m = s.ch * 0.35;
        s.ch -= m;
        const [x, y] = segWorld(b, k);
        addCoal(sim, x + (Math.random() - 0.5) * 0.02, y - s.r * 0.8, m, s.Ts, { vx: (Math.random() - 0.5) * 0.1 });
        sim.events.push({ type: 'shed', x, y });
      }
    }
    // thin sticks that have charred right through are too weak to hold together: they snap and
    // drop as glowing pieces, which is how kindling leaves an ember bed under the logs
    if (b.segs[0].r0 < 0.012 && sim.tongs.held !== b) {
      for (let k = 0; k < b.segs.length; k++) {
        const s = b.segs[k];
        if (s.ws + s.wc < 0.04 * s.m0 && s.ch > 2.5e-4 && s.Ts > 350 && Math.random() < dt * 0.02) {
          if (b.segs.length <= 2) { for (const q of b.segs) if (segMassSolid(q) > 2.5e-4) breakToCoals(sim, q, b.x, b.y, b); removeBody(sim, b); }
          else splitBody(sim, b, k);
          break;
        }
      }
      if (!sim.bodies.includes(b)) continue;
    }
    updateGeometry(b);
    // ends that have burnt away
    const n = b.segs.length;
    const gone = s => s.r < 0.28 * s.r0 || segMassSolid(s) < 0.03 * s.m0;
    if (gone(b.segs[n - 1]) || gone(b.segs[0])) {
      const k = gone(b.segs[n - 1]) ? n - 1 : 0;
      if (n <= 2) { for (const s of b.segs) if (segMassSolid(s) > 3e-4) breakToCoals(sim, s, b.x, b.y, b); removeBody(sim, b); continue; }
      splitBody(sim, b, k);
      continue;
    }
    // burnt through in the middle
    let weak = -1;
    for (let k = 1; k < n - 1; k++) if (gone(b.segs[k])) { weak = k; break; }
    if (weak >= 0 && sim.tongs.held !== b) { splitBody(sim, b, weak); continue; }
    if (Math.abs(b.r - b.lastR) > 0.0006) { b.lastR = b.r; b.sleep = false; wakeNear(sim, b, 0.01); }
  }
  // too many coals: the smallest cold ones crumble to ash
  if (ncoal > MAX_COALS) {
    const coals = sim.bodies.filter(b => b.kind === 'coal').sort((a, c) => segMassSolid(a.segs[0]) * (a.segs[0].Ts + 50) - segMassSolid(c.segs[0]) * (c.segs[0].Ts + 50));
    for (let i = 0; i < ncoal - MAX_COALS; i++) { sim.ashLevel += 2e-4; removeBody(sim, coals[i]); }
  }
  sim.ashLevel = Math.min(sim.ashLevel, 0.03);
}

// ---------------- sparks and sound events ----------------
function sparksStep(sim, dt) {
  const F = sim.F;
  for (const b of sim.bodies) {
    for (const s of b.segs) {
      // trapped steam and resin burst through hot char: pops throw sparks
      if (s.crack > 0) {
        const rate = s.crack * 4e4 * (s.Ts > 250 ? 1 : 0.3);
        if (Math.random() < rate * dt) {
          s.crack *= 0.4;
          const big = Math.random() < 0.25;
          sim.events.push({ type: 'pop', x: s.wx, y: s.wy, big });
          const n = big ? 3 + (Math.random() * 6 | 0) : (Math.random() < 0.5 ? 1 : 0);
          for (let i = 0; i < n; i++) sim.sparks.push({ x: s.wx, y: s.wy + s.r, vx: (Math.random() - 0.5) * 1.2, vy: 0.4 + Math.random() * 1.4, T: 1100 + Math.random() * 200, life: 0.6 + Math.random() * 1.6 });
        }
        s.crack *= Math.exp(-dt * 0.5);
      }
    }
  }
  for (let i = sim.sparks.length - 1; i >= 0; i--) {
    const p = sim.sparks[i];
    const ux = sampleU(F.u, p.x, p.y), uy = sampleV(F.v, p.x, p.y);
    p.vx += ((ux - p.vx) * 6 - 0) * dt; p.vy += ((uy - p.vy) * 6 - 2) * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.life -= dt; p.T -= dt * 350;
    if (p.x < 0 || p.x > W) p.vx *= -0.5, p.x = clamp(p.x, 0, W);
    if (p.life <= 0 || p.y > H || p.y < 0 || p.T < 500) sim.sparks.splice(i, 1);
  }
  if (sim.sparks.length > 160) sim.sparks.splice(0, sim.sparks.length - 160);
}

// ---------------- public api ----------------
const api = {
  step(dtR) {
    dtR = Math.min(dtR, 1 / 20);
    const sub = 4, h = dtR / sub;
    for (let i = 0; i < sub; i++) physicsStep(this, h);
    for (const b of this.bodies) if (b.hit > 0.02) { this.events.push({ type: b.kind === 'coal' ? 'clink' : 'thud', x: b.x, y: b.y, e: b.hit, r: b.r }); b.hit = 0; } else b.hit = 0;
    gasStep(this, dtR);
    this.thermAcc += dtR;
    if (this.thermAcc >= this.thermDt) { thermalStep(this, this.thermAcc); this.thermAcc = 0; }
    sparksStep(this, dtR);
    if (this.match) { this.match.life -= dtR; if (this.match.life <= 0 && !this.match.held) this.match = null; }
    this.t += dtR;
    this.summarize();
  },
  summarize() {
    const st = this.stats;
    st.hrr = st.hrrGas || 0;
    let hot = 0, flame = 0;
    for (const b of this.bodies) for (const s of b.segs) if (s.Ts > 450) hot += s.A * (s.Ts - 450);
    st.hotArea = hot;
    st.flame = st.hrr;
    // room light: what leaves through the front, smoothed
    const light = (st.rad || 0) / 6000;
    st.glow += (clamp(light, 0, 3) - st.glow) * 0.05;
    st.status = st.hrr > 9000 ? 'Roaring' : st.hrr > 3000 ? 'Burning well' : st.hrr > 600 ? 'Low flames' : hot > 2 ? 'Glowing embers' : hot > 0.05 ? 'Dying embers' : 'Out';
    void flame;
  },
  addWood(type, x, y, a, opts) { return addWood(this, type, x, y, a, opts); },
  addCoal(x, y, m, T, extra) { return addCoal(this, x, y, m, T, extra); },
  addLighter(x, y) { return addLighter(this, x, y); },
  pick(x, y) {   // the piece under a point (tongs reach), nearest surface first
    let best = null, bd = 0.012;
    for (const b of this.bodies) {
      axis(b, _B);
      const t = projT(x, y, _B[0], _B[1], _B[2], _B[3]);
      const d = Math.hypot(x - (_B[0] + (_B[2] - _B[0]) * t), y - (_B[1] + (_B[3] - _B[1]) * t)) - b.r;
      const score = d - (b.kind === 'coal' ? 0 : 0.004);
      if (score < bd) { bd = score; best = b; }
    }
    return best;
  },
  grab(b, x, y) {
    const T = this.tongs, c = Math.cos(b.a), s = Math.sin(b.a);
    const dx = x - b.x, dy = y - b.y;
    let lx = dx * c + dy * s, ly = -dx * s + dy * c;
    lx = clamp(lx, -b.hl, b.hl); ly = clamp(ly, -b.r, b.r) * 0.5;
    T.held = b; T.ax = lx; T.ay = ly; T.ang = b.a; T.x = x; T.y = y;
    b.sleep = false; wakeNear(this, b, 0.02);
    // shake loose ash
    for (const sg of b.segs) { this.ashLevel += sg.ash * 0.5 * 2e-3; sg.ash *= 0.5; }
  },
  release() { const b = this.tongs.held; this.tongs.held = null; if (b) { b.sleep = false; wakeNear(this, b, 0.02); } },
  rotateHeld(da) { if (this.tongs.held) this.tongs.ang += da; },
  strikeMatch(x, y) { this.match = { x, y, life: 14, held: true }; },
  live() {   // anything still alight or able to relight?
    for (const b of this.bodies) for (const s of b.segs) if (s.Ts > 200) return true;
    return !!this.match;
  },
};

// a fire that has been going for a while: a bed of coals, a charred log under a smaller one
function seed(sim, preset = 'burning') {
  sim.bodies.length = 0;
  if (preset === 'burning') {
    for (const p of sim.walls.all) p.T = 260 + 160 * Math.exp(-(((p.y - 0.12) / 0.25) ** 2));
    for (let i = 0; i < 46; i++) {
      const x = 0.08 + Math.random() * (W - 0.16), y = 0.05 + Math.random() * 0.035;
      addCoal(sim, x, y, 0.002 + Math.random() * 0.006, 620 + Math.random() * 180);
    }
    const heat = (b, Ts, Tc, charDepth, dryness) => {
      for (const s of b.segs) {
        s.Ts = Ts * (0.9 + 0.2 * Math.random()); s.Tc = Tc; s.Tp = 330;
        const burn = Math.min(0.6, charDepth / s.r0 * 2);
        const dw = s.ws * 0.9 + s.wc * burn * 0.4;
        s.ws -= s.ws * 0.9; s.wc -= s.wc * burn * 0.4;
        s.ch += dw * Y_CHAR; s.mos = 0; s.moc *= 1 - dryness;
        s.ash = s.ch * 0.01;
      }
      updateGeometry(b);
    };
    const a = addWood(sim, 'medium', W * 0.48, 0.115, 0.04);
    heat(a, 520, 170, 0.012, 0.6);
    const c = addWood(sim, 'small', W * 0.42, 0.2, -0.32);
    heat(c, 470, 120, 0.008, 0.5);
    const d = addWood(sim, 'kindling', W * 0.62, 0.17, 0.75);
    heat(d, 430, 200, 0.006, 0.8);
    // hot gas so the wood gas lights straight away
    const F = sim.F;
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const x = (i + 0.5) * DX, y = (j + 0.5) * DX;
      F.T[id(i, j)] = 250 + 600 * Math.exp(-(((x - 0.3) / 0.2) ** 2) - (((y - 0.25) / 0.2) ** 2));
    }
  } else if (preset === 'laid') {
    // an unlit fire, laid ready: a bundle of twigs on the grate, kindling over it, a small log on top
    for (let i = 0; i < 10; i++) addWood(sim, 'twig', W * 0.5 + (Math.random() - 0.5) * 0.05, 0.045 + i * 0.007, (Math.random() - 0.5) * 0.25);
    addWood(sim, 'kindling', W * 0.47, 0.13, 0.2);
    addWood(sim, 'kindling', W * 0.53, 0.15, -0.2);
    addWood(sim, 'kindling', W * 0.5, 0.17, 0.05);
    addWood(sim, 'small', W * 0.5, 0.23, 0.03);
  }
  // settle
  for (let i = 0; i < 90; i++) for (let k = 0; k < 4; k++) physicsStep(sim, 1 / 240);
}

const Sim = { create, seed, KINDS, W, H, NX, NY, DX, TS, T_ROOM, GRATE_X, GRATE_Y, GRATE_R, segMassSolid };
if (typeof module !== 'undefined' && module.exports) module.exports = Sim;
root.FireSim = Sim;
})(typeof globalThis !== 'undefined' ? globalThis : this);
