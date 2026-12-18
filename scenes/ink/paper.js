// Paper and ink: a reference model that runs on the CPU. The page runs the same rules on the GPU
// (render.js); tools/inktest.mjs tests these.
//
// The sheet is a grid of 0.5 mm cells. Each cell has fibres that set how much water it holds
// (cap), how easily water passes to its neighbours along x and y (kx, ky), how wet a neighbour
// must be before water can push into it when it is dry (thr), and how high its surface stands (h).
//
// Per cell:
//   s   water standing on the surface, from the brush
//   w   water held in the fibres (0 .. cap)
//   ps  carbon suspended in the surface water
//   pw  carbon carried in the fibre water
//   pf  carbon bound to the fibres: it never moves again
//
// Water units: 1 = the water a cell's fibres hold when saturated (about 0.02 mm³).
// Carbon units: 1 = enough to make a cell fully black.

export const CELL_MM = 0.5;
export const SIM_DT = 1 / 240;          // seconds per step
export const EPS = 0.02;                // below this a cell counts as dry

// how each paper behaves
export const PAPERS = {
  raw:   { name: 'Raw',        absorb: 8.0,  perm: 1.2,  thr: 0.12, filter: 0.05, evapW: 1 / 80, evapS: 0.03, drain: 0.008 },
  half:  { name: 'Half-sized', absorb: 1.6,  perm: 0.5,  thr: 0.45, filter: 0.25, evapW: 1 / 75, evapS: 0.03, drain: 0.006 },
  sized: { name: 'Sized',      absorb: 0.18, perm: 0.14, thr: 0.62, filter: 0.7,  evapW: 1 / 70, evapS: 0.035, drain: 0.004 },
};
export const K = {
  flowW: 30,         // capillary flow through fibres, per second (times the fibres' permeability)
  flowS: 18,         // spreading of the surface film, per second
  pinS: 0.55,        // a surface film this deep spills into dry neighbours
  mobility: 0.72,    // carbon moves this much more slowly than the water carrying it, ...
  glueMob: 1.5,      // ... and more slowly still in thick ink, whose glue clumps it
  glueW: 1.4,        // thick ink is viscous: water moves 1 / (1 + glueW * c)
  bind: 0.05,        // carbon binds to fibres, per second, ...
  glueBind: 3.0,     // ... faster in thick ink, ...
  trap: 40,          // ... and far faster in fibres only partly wet: carbon is filtered out at a
                     //     wet front, darkening the edge, while the water runs on (a pale halo)
  diffW: 3,          // carbon drifting through still fibre water, cells² per second
  diffS: 25,         // ... and through the surface film, where it blooms
  edgeEvap: 3.0,     // evaporation is this much faster at a wet edge, ...
  nearEvap: 5.0,     // ... and this much faster within a few mm of dry paper, where the air is
                     //     driest: water flows outward to replace it, carrying carbon to the edge
  nearCell: 4,       // the dryness field is kept at 1/4 resolution ...
  nearBlur: 2,       // ... and blurred twice (about 4 mm)
};

// a small seeded random generator
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// lay random fibres and derive each cell's capacity, permeability, wetting threshold and height
export function makeFibres(W, H, kind = 'half', seed = 7) {
  const P = PAPERS[kind], R = rng(seed);
  const D = new Float32Array(W * H), XX = new Float32Array(W * H), YY = new Float32Array(W * H);
  // fibres lie mostly along the sheet's length (y), as paper made on a mould does
  const n = Math.round(W * H / 3.5);
  for (let f = 0; f < n; f++) {
    let x = R() * W, y = R() * H;
    let a = Math.PI / 2 + (R() - 0.5) * 2.2;
    const len = 4 + R() * 14, wgt = 0.5 + R();
    for (let k = 0; k < len; k++) {
      const i = x | 0, j = y | 0;
      if (i >= 0 && j >= 0 && i < W && j < H) {
        const o = i + j * W, cx = Math.cos(a), cy = Math.sin(a);
        D[o] += wgt; XX[o] += wgt * cx * cx; YY[o] += wgt * cy * cy;
      }
      x += Math.cos(a) * 0.8; y += Math.sin(a) * 0.8; a += (R() - 0.5) * 0.25;
    }
  }
  let mean = 0; for (let o = 0; o < W * H; o++) mean += D[o]; mean /= W * H;
  const cap = new Float32Array(W * H), kx = new Float32Array(W * H), ky = new Float32Array(W * H);
  const thr = new Float32Array(W * H), h = new Float32Array(W * H);
  // a blurred density for the surface height: fibre bundles stand up
  const B = new Float32Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    let s = 0, c = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const ii = i + di, jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= W || jj >= H) continue;
      s += D[ii + jj * W]; c++;
    }
    B[i + j * W] = s / c;
  }
  for (let o = 0; o < W * H; o++) {
    const d = Math.min(2, D[o] / mean);              // 0 = a gap, 1 = average, 2 = dense
    const t = D[o] > 0 ? (XX[o] - YY[o]) / D[o] : 0;  // +1 along x, -1 along y
    cap[o] = 0.6 + 0.4 * d;
    kx[o] = P.perm * (0.45 + 0.4 * Math.min(d, 1.4)) * (1 + 0.45 * t);
    ky[o] = P.perm * (0.45 + 0.4 * Math.min(d, 1.4)) * (1 - 0.45 * t);
    thr[o] = Math.min(0.95, P.thr + 0.3 * R() * R() + 0.22 * Math.max(0, 1 - d));
    h[o] = Math.min(1, Math.max(0, 0.25 * B[o] / mean + 0.2 * d + 0.25 * R()));
  }
  return { W, H, kind, cap, kx, ky, thr, h };
}

export function createPaper(W, H, { kind = 'half', seed = 7 } = {}) {
  const F = makeFibres(W, H, kind, seed);
  const P = PAPERS[kind];
  const N = W * H;
  const st = () => ({ s: new Float32Array(N), w: new Float32Array(N), ps: new Float32Array(N), pw: new Float32Array(N) });
  let A = st(), B = st();
  const pf = new Float32Array(N);
  const L = { waterIn: 0, inkIn: 0, evaporated: 0, felt: 0 };
  const paper = { W, H, kind, F, P, pf, L, t: 0 };
  Object.defineProperties(paper, {
    s: { get: () => A.s }, w: { get: () => A.w }, ps: { get: () => A.ps }, pw: { get: () => A.pw },
  });

  const wet = o => A.s[o] + A.w[o] > EPS;

  // how much dry paper lies nearby, at a quarter of the resolution, blurred
  const NW = Math.ceil(W / K.nearCell), NH = Math.ceil(H / K.nearCell);
  const near = new Float32Array(NW * NH), nearTmp = new Float32Array(NW * NH);
  let nearAge = 1e9;
  function updateNear() {
    near.fill(0);
    const c = K.nearCell;
    for (let J = 0; J < NH; J++) for (let I = 0; I < NW; I++) {
      let d = 0, n = 0;
      for (let j = J * c; j < Math.min(H, J * c + c); j++) for (let i = I * c; i < Math.min(W, I * c + c); i++) { d += wet(i + j * W) ? 0 : 1; n++; }
      near[I + J * NW] = d / n;
    }
    for (let b = 0; b < K.nearBlur; b++) {
      for (let J = 0; J < NH; J++) for (let I = 0; I < NW; I++) {
        let sum = 0, n = 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          const a = Math.min(NW - 1, Math.max(0, I + di)), bb = Math.min(NH - 1, Math.max(0, J + dj));
          sum += near[a + bb * NW]; n++;
        }
        nearTmp[I + J * NW] = sum / n;
      }
      near.set(nearTmp);
    }
  }
  paper.near = near; paper.NW = NW;

  // pass 1, per cell: surface water soaks into the fibres, water evaporates and drains into the
  // felt, carbon binds to the fibres; what is left when a cell dries out is bound where it lies
  function exchange(dt) {
    if (++nearAge >= 6) { updateNear(); nearAge = 0; }
    const { s, w, ps, pw } = A, O = B, { cap } = F;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const o = i + j * W;
      let S = s[o], Wt = w[o], PS = ps[o], PW = pw[o];
      if (S + Wt + PS + PW === 0) { O.s[o] = 0; O.w[o] = 0; O.ps[o] = 0; O.pw[o] = 0; continue; }
      let dry = 0;
      if (S + Wt > EPS) {
        dry += i > 0 && !wet(o - 1) ? 1 : 0; dry += i < W - 1 && !wet(o + 1) ? 1 : 0;
        dry += j > 0 && !wet(o - W) ? 1 : 0; dry += j < H - 1 && !wet(o + W) ? 1 : 0;
      }
      const edge = 1 + K.edgeEvap * dry / 4 + K.nearEvap * near[((i / K.nearCell) | 0) + ((j / K.nearCell) | 0) * NW];
      // soaking in: the fibres filter some carbon out, which stays on the surface
      const q = Math.min(S, P.absorb * Math.max(0, cap[o] - Wt) * dt);
      const pq = S > 0 ? q * (PS / S) * (1 - P.filter) : 0;
      S -= q; PS -= pq; Wt += q; PW += pq;
      // evaporation from the surface film, then from the fibres
      const es = Math.min(S, P.evapS * edge * dt);
      S -= es;
      const ew = Math.min(Wt, P.evapW * edge * (Wt / cap[o]) * dt);
      const dr = Math.min(Wt - ew, P.drain * Wt * dt);
      Wt -= ew + dr;
      L.evaporated += es + ew; L.felt += dr;
      if (S < 1e-4) { pf[o] += PS; PS = 0; L.evaporated += S; S = 0; }
      // binding, faster where the ink is thick with glue
      const c = Wt > 1e-6 ? PW / Wt : 0, sat = Wt / cap[o];
      const bind = Math.min(PW, K.bind * (1 + K.glueBind * c) * (1 + K.trap * trapAt(sat)) * PW * dt);
      PW -= bind; pf[o] += bind;
      // carbon in barely damp fibres is stuck where it is
      if (Wt < EPS) { pf[o] += PW; PW = 0; }
      if (Wt < 1e-4) { L.evaporated += Wt; Wt = 0; }
      O.s[o] = S; O.w[o] = Wt; O.ps[o] = PS; O.pw[o] = PW;
    }
    [A, B] = [B, A];
  }

  // pass 2, between neighbours: capillary flow through the fibres and spreading of the surface
  // film. Each pair's flux is computed the same way from both sides, so nothing is lost.
  function flowPair(o, n, k, dt, out) {
    const { s, w, ps, pw } = A, { cap, thr } = F;
    // fibres: water moves from wetter to drier, but only pushes into a dry cell once the wet one
    // is wet enough to overcome that cell's threshold
    const si = w[o] / cap[o], sn = w[n] / cap[n], d = si - sn;
    let fw = 0, fp = 0;
    if (d > 0 ? (w[n] > EPS || si > thr[n]) : (w[o] > EPS || sn > thr[o])) {
      const up = d > 0 ? o : n;
      const c = w[up] > 1e-6 ? pw[up] / w[up] : 0;
      fw = K.flowW * k * dt * Math.min(cap[o], cap[n]) * d / (1 + K.glueW * c);
      fp = fw * c * K.mobility / (1 + K.glueMob * c);
    }
    // carbon drifts from strong ink toward weak where both cells are damp
    if (w[o] > EPS && w[n] > EPS) {
      const ci = pw[o] / w[o], cn = pw[n] / w[n];
      fp += K.diffW * k * dt * (ci - cn) * Math.min(w[o], w[n]) / (1 + K.glueW * 0.5 * (ci + cn));
    }
    // the surface film levels out where both cells are wet, and spills when it is deep
    let fs = 0, fps = 0;
    const ds = s[o] - s[n];
    if (ds > 0 ? (s[n] > 1e-4 || s[o] > K.pinS) : (s[o] > 1e-4 || s[n] > K.pinS)) {
      const up = ds > 0 ? o : n;
      fs = K.flowS * dt * ds * 0.5;
      fps = s[up] > 1e-6 ? fs * ps[up] / s[up] : 0;
    }
    if (s[o] > 1e-4 && s[n] > 1e-4) {
      const ci = ps[o] / s[o], cn = ps[n] / s[n];
      fps += K.diffS * dt * (ci - cn) * Math.min(s[o], s[n]) / (1 + K.glueW * 0.5 * (ci + cn));
    }
    out[0] += fw; out[1] += fp; out[2] += fs; out[3] += fps;
  }
  function flow(dt) {
    const { s, w, ps, pw } = A, O = B, { kx, ky } = F;
    const out = [0, 0, 0, 0];
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const o = i + j * W;
      out[0] = out[1] = out[2] = out[3] = 0;
      if (i > 0) flowPair(o, o - 1, 0.5 * (kx[o] + kx[o - 1]), dt, out);
      if (i < W - 1) flowPair(o, o + 1, 0.5 * (kx[o] + kx[o + 1]), dt, out);
      if (j > 0) flowPair(o, o - W, 0.5 * (ky[o] + ky[o - W]), dt, out);
      if (j < H - 1) flowPair(o, o + W, 0.5 * (ky[o] + ky[o + W]), dt, out);
      O.w[o] = w[o] - out[0]; O.pw[o] = pw[o] - out[1]; O.s[o] = s[o] - out[2]; O.ps[o] = ps[o] - out[3];
    }
    [A, B] = [B, A];
  }

  // the brush's touch: a disc of water and carbon, flat across and crisp at the rim, landing only where the bristles reach the
  // paper (a wet, pressed brush reaches everywhere; a dry one only the high fibres)
  paper.stamp = (x, y, r, water, ink, reach) => {
    const i0 = Math.max(0, Math.floor(x - r)), i1 = Math.min(W - 1, Math.ceil(x + r));
    const j0 = Math.max(0, Math.floor(y - r)), j1 = Math.min(H - 1, Math.ceil(y + r));
    let laid = 0, inkLaid = 0;
    const norm = stampNorm(r);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = i + 0.5 - x, dy = j + 0.5 - y, q0 = 1 - (dx * dx + dy * dy) / (r * r);
      if (q0 <= 0) continue;
      const q = Math.sqrt(q0), o = i + j * W;
      const k = q / norm * contact(F.h[o], reach);
      A.s[o] += water * k; A.ps[o] += ink * k;
      laid += water * k; inkLaid += ink * k;
    }
    L.waterIn += laid; L.inkIn += inkLaid;
    return [laid, inkLaid];
  };
  paper.step = (dt = SIM_DT) => { exchange(dt); flow(dt); paper.t += dt; };
  paper.run = seconds => { const n = Math.round(seconds / SIM_DT); for (let k = 0; k < n; k++) paper.step(); };
  paper.totals = () => {
    let s = 0, w = 0, ps = 0, pw = 0, f = 0;
    for (let o = 0; o < N; o++) { s += A.s[o]; w += A.w[o]; ps += A.ps[o]; pw += A.pw[o]; f += pf[o]; }
    return { s, w, ps, pw, pf: f, water: s + w, ink: ps + pw + f };
  };
  // how dark a cell looks: all the carbon in it, wet or bound
  paper.ink = o => A.ps[o] + A.pw[o] + pf[o];
  paper.wet = wet;
  return paper;
}

// trapping acts in barely wet fibres: 1 below 10% saturation, gone above 45%
export function trapAt(sat) { const e = (0.45 - sat) / 0.35; return e <= 0 ? 0 : e >= 1 ? 1 : e * e * (3 - 2 * e); }

// how much of a cell the bristles touch: reach 1 touches everything, 0 nothing; in between only
// the cells whose fibres stand higher than 1 - reach
export function contact(h, reach) {
  const t = 1 - reach;
  const e = (h - t) / 0.12 + 0.5;
  return e <= 0 ? 0 : e >= 1 ? 1 : e * e * (3 - 2 * e);
}

// the sum of the stamp's weights over whole cells, so a stamp lays exactly what it carries
const normCache = new Map();
export function stampNorm(r) {
  const key = Math.round(r * 64);
  let v = normCache.get(key);
  if (v !== undefined) return v;
  // the sum depends on where the centre falls within a cell; average over offsets
  let tot = 0, n = 0;
  for (let oy = 0; oy < 4; oy++) for (let ox = 0; ox < 4; ox++) {
    const x = (ox + 0.5) / 4, y = (oy + 0.5) / 4;
    let s = 0;
    for (let j = Math.floor(y - r) - 1; j <= Math.ceil(y + r) + 1; j++) for (let i = Math.floor(x - r) - 1; i <= Math.ceil(x + r) + 1; i++) {
      const dx = i + 0.5 - x, dy = j + 0.5 - y, q = 1 - (dx * dx + dy * dy) / (r * r);
      if (q > 0) s += Math.sqrt(q);
    }
    tot += s; n++;
  }
  v = tot / n;
  normCache.set(key, v);
  return v;
}
