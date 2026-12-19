// Zen garden: the raked gravel bed as a height field.
//
// The bed is 2.4 × 1.6 m of crushed granite, 2–4 mm grains, on a 768 × 512 grid (3.125 mm cells).
// Each cell holds the height of the gravel surface relative to the nominal level, in metres.
//   - Tools move gravel and never make or lose any: a tine's tip is a cone that cuts what stands above it,
//     pushing what it meets aside into ridges and a little ahead of itself; a board shaves to its edge and
//     carries the surplus; a stone pressed in pushes up a rim.
//   - Gravel then slumps wherever it stands steeper than its angle of repose (40° for angular granite),
//     moving downhill until every slope holds. That one rule shapes the ridges, makes crossing grooves
//     fill each other, and lets a rim collapse back around a stone.
//   - Stones and moss are solid: gravel neither flows into them nor is cut there.
// Tools have the dimensions of real garden rakes: wide wooden teeth, because a narrow tine's groove
// would be steeper than the gravel can stand and slump almost flat.
// Bed coordinates: x across (0..W), z toward the viewer (0..D).

export const W = 2.4, D = 1.6, NX = 768, NZ = 512, DX = W / NX;
export const REPOSE = 40 * Math.PI / 180;   // angular crushed granite with its fines
const TAN = Math.tan(REPOSE);
const DMAX = TAN * DX, DMAXD = TAN * DX * Math.SQRT2;
export const FLOOR = -0.06;          // the bed is 6 cm of gravel over compacted ground
export const MAT = { GRAVEL: 0, STONE: 1, MOSS: 2 };
const TS = 16, TNX = NX / TS, TNZ = NZ / TS;

// tools: tines are cones with a rounded tip
export const TOOLS = {
  rake:  { tines: 7,  spacing: 0.065, r: 0.016,  depth: 0.012 },    // the big wooden rake, teeth 3 cm wide
  fine:  { tines: 12, spacing: 0.030, r: 0.0075, depth: 0.0055 },   // a narrower rake for fine texture
  tine:  { tines: 1,  spacing: 0,     r: 0.012,  depth: 0.0095 },   // a single bamboo point
  board: { length: 0.40 },
};
export const SINK = 0.008;           // how far a stone set down by hand settles into the gravel

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
// a fixed pseudo-random stream so seeded gardens repeat
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9 >>> 0) / 4294967296); }

export function createSand() {
  const N = NX * NZ;
  const S = {
    W, D, NX, NZ, DX,
    h: new Float32Array(N),        // gravel surface (under a stone: the gravel beneath it)
    mat: new Uint8Array(N),        // what the cell is: gravel, stone or moss
    top: new Float32Array(N),      // height of a stone or moss surface above the cell (for shading and shadows)
    dh: new Float32Array(N),
    stones: [],
    dirty: null,                   // cells changed since the renderer last looked
    tiles: new Uint8Array(TNX * TNZ),   // 16 × 16-cell tiles that may still be settling
    nActive: 0,
  };
  const id = (i, j) => i + j * NX;
  const solid = k => S.mat[k] !== MAT.GRAVEL;

  function mark(R, i0, j0, i1, j1) {
    i0 = clamp(i0, 0, NX - 1); j0 = clamp(j0, 0, NZ - 1); i1 = clamp(i1, 0, NX - 1); j1 = clamp(j1, 0, NZ - 1);
    if (!R) return { i0, j0, i1, j1 };
    R.i0 = Math.min(R.i0, i0); R.j0 = Math.min(R.j0, j0); R.i1 = Math.max(R.i1, i1); R.j1 = Math.max(R.j1, j1);
    return R;
  }
  const wake = (ti, tj) => { if (ti >= 0 && tj >= 0 && ti < TNX && tj < TNZ) S.tiles[ti + tj * TNX] = 1; };
  S.touch = (i0, j0, i1, j1) => {
    S.dirty = mark(S.dirty, i0, j0, i1, j1);
    const a0 = Math.max(0, Math.floor((i0 - 1) / TS)), a1 = Math.min(TNX - 1, Math.floor((i1 + 1) / TS));
    const b0 = Math.max(0, Math.floor((j0 - 1) / TS)), b1 = Math.min(TNZ - 1, Math.floor((j1 + 1) / TS));
    for (let tj = b0; tj <= b1; tj++) for (let ti = a0; ti <= a1; ti++) S.tiles[ti + tj * TNX] = 1;
  };
  S.settled = () => { for (let t = 0; t < S.tiles.length; t++) if (S.tiles[t]) return false; return true; };
  S.cellOf = (x, z) => [Math.floor(x / DX), Math.floor(z / DX)];

  // bilinear sample of the surface (gravel, or the top of a stone or moss)
  S.sample = (x, z) => {
    const fx = clamp(x / DX - 0.5, 0, NX - 1.001), fz = clamp(z / DX - 0.5, 0, NZ - 1.001);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = id(i, j);
    const g = k2 => solid(k2) ? S.top[k2] : S.h[k2];
    return (g(k) * (1 - u) + g(k + 1) * u) * (1 - v) + (g(k + NX) * (1 - u) + g(k + NX + 1) * u) * v;
  };
  S.gravelAt = (x, z) => {
    const i = clamp(Math.floor(x / DX), 0, NX - 1), j = clamp(Math.floor(z / DX), 0, NZ - 1);
    return S.h[id(i, j)];
  };

  // put a volume (as cell-heights) down at a point, split over the four nearest gravel cells
  const dw = new Float64Array(4), dk = new Int32Array(4);
  function deposit(x, z, v) {
    const fx = x / DX - 0.5, fz = z / DX - 0.5;
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, w = fz - j;
    dw[0] = (1 - u) * (1 - w); dw[1] = u * (1 - w); dw[2] = (1 - u) * w; dw[3] = u * w;
    let ok = 0;
    for (let q = 0; q < 4; q++) {
      const ii = i + (q & 1), jj = j + (q >> 1);
      if (ii < 0 || jj < 0 || ii >= NX || jj >= NZ || S.mat[dk[q] = ii + jj * NX]) dw[q] = 0;
      ok += dw[q];
    }
    if (ok < 1e-6) return v;   // nowhere to put it here: the caller keeps it
    for (let q = 0; q < 4; q++) if (dw[q] > 0) S.h[dk[q]] += v * dw[q] / ok;
    return 0;
  }
  S.deposit = deposit;

  // ---------------- slumping to the angle of repose ----------------
  // Passes over the tiles still settling. A cell steeper than the angle of repose to any neighbour
  // sends gravel down to them, in proportion to how far each slope is over. Gauss–Seidel (in place),
  // alternating scan direction so no direction is favoured. A tile where nothing moved goes quiet;
  // one where something did keeps itself and its neighbours awake for the next pass.
  const NB = [[1, 0, DMAX], [-1, 0, DMAX], [0, 1, DMAX], [0, -1, DMAX], [1, 1, DMAXD], [-1, 1, DMAXD], [1, -1, DMAXD], [-1, -1, DMAXD]];
  const NBK = NB.map(([a, b]) => a + b * NX);
  const ex = new Float64Array(8);
  const list = new Int32Array(TNX * TNZ);
  let parity = 0;
  function relaxPass() {
    const { h, mat, tiles } = S;
    let n = 0;
    for (let t = 0; t < tiles.length; t++) if (tiles[t]) { list[n++] = t; tiles[t] = 0; }
    if (!n) return 0;
    parity ^= 1;
    let worst = 0;
    let i0 = NX, j0 = NZ, i1 = -1, j1 = -1;
    for (let qq = 0; qq < n; qq++) {
      const t = list[parity ? qq : n - 1 - qq], ti = t % TNX, tj = (t / TNX) | 0;
      let moved = false;
      for (let jj = 0; jj < TS; jj++) for (let ii = 0; ii < TS; ii++) {
        const i = ti * TS + (parity ? ii : TS - 1 - ii), j = tj * TS + (parity ? jj : TS - 1 - jj);
        const c = i + j * NX;
        if (mat[c]) continue;
        const hc = h[c];
        const edge = i === 0 || j === 0 || i === NX - 1 || j === NZ - 1;
        let sum = 0, emax = 0;
        for (let m = 0; m < 8; m++) {
          ex[m] = 0;
          if (edge) { const a = i + NB[m][0], b = j + NB[m][1]; if (a < 0 || b < 0 || a >= NX || b >= NZ) continue; }
          const k = c + NBK[m];
          if (mat[k]) continue;
          const e = hc - h[k] - NB[m][2];
          if (e > 0) { ex[m] = e; sum += e; if (e > emax) emax = e; }
        }
        if (emax <= 1e-7) continue;
        if (emax > worst) worst = emax;
        moved = true;
        const mv = 0.5 * emax;
        h[c] -= mv;
        for (let m = 0; m < 8; m++) if (ex[m] > 0) h[c + NBK[m]] += mv * ex[m] / sum;
      }
      if (moved) {
        for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) wake(ti + a, tj + b);
        if (ti * TS - 1 < i0) i0 = ti * TS - 1; if (ti * TS + TS > i1) i1 = ti * TS + TS;
        if (tj * TS - 1 < j0) j0 = tj * TS - 1; if (tj * TS + TS > j1) j1 = tj * TS + TS;
      }
    }
    if (i1 >= 0) S.dirty = mark(S.dirty, i0, j0, i1, j1);
    return worst;
  }
  // settle for up to `passes` passes; returns the steepest excess left (m)
  S.relax = (passes = 6) => {
    let worst = 0;
    for (let p = 0; p < passes; p++) { worst = relaxPass(); if (!worst) break; }
    return worst;
  };
  S.settle = (maxPasses = 3000) => { for (let p = 0; p < maxPasses; p++) if (!relaxPass()) break; };

  // ---------------- tools ----------------
  // A rake: tines along the head, the head swept by the hand. move() takes the head centre and the
  // direction the head bar lies along; tines cut between their last and new positions.
  S.rake = (spec, pressure = 1) => {
    const n = spec.tines, r = spec.r;
    const slope = TAN;   // the tooth's flanks are as steep as the gravel can stand behind it
    const T = {
      spec, pressure, tines: [], ref: null, travel: 0, cut: 0,
      move(x, z, angle, p = T.pressure) {
        T.pressure = p;
        const bx = Math.cos(angle), bz = Math.sin(angle);
        const pos = [];
        for (let k = 0; k < n; k++) { const o = (k - (n - 1) / 2) * spec.spacing; pos.push([x + bx * o, z + bz * o]); }
        if (!T.tines.length) { T.tines = pos.map(p0 => ({ x: p0[0], z: p0[1], load: 0 })); return; }
        // how far the head moved, and which way
        let mx = 0, mz = 0;
        for (let k = 0; k < n; k++) { mx += pos[k][0] - T.tines[k].x; mz += pos[k][1] - T.tines[k].z; }
        mx /= n; mz /= n;
        const dist = Math.hypot(mx, mz);
        if (dist < DX * 0.25) return;
        const dx = mx / dist, dz = mz / dist;
        // the head rides the gravel ahead of it; tines bite to their depth below that
        let ahead = 0;
        for (const [px, pz] of pos) ahead += S.sample(px + dx * 0.025, pz + dz * 0.025);
        ahead /= n;
        T.ref = T.ref === null ? ahead : T.ref + (ahead - T.ref) * 0.25;
        T.travel += dist;
        const bite = Math.min(1, T.travel / 0.02) * spec.depth * clamp(T.pressure, 0.2, 1.6);
        const yb = Math.max(FLOOR + 0.004, T.ref - bite);
        for (let k = 0; k < n; k++) {
          const t = T.tines[k], [nx, nz] = pos[k];
          const sx = nx - t.x, sz = nz - t.z, sl = Math.hypot(sx, sz);
          const steps = Math.max(1, Math.ceil(sl / (DX * 0.5)));
          const ux = sl > 1e-9 ? sx / sl : dx, uz = sl > 1e-9 ? sz / sl : dz;
          for (let s = 1; s <= steps; s++) {
            const f = s / steps;
            cone(t, t.x + sx * f, t.z + sz * f, ux, uz, r, yb, slope);
          }
          t.x = nx; t.z = nz;
        }
      },
      // lifting the rake drops what each tine was pushing as a small heap
      end() {
        for (const t of T.tines) { if (t.load > 0) spill(t.x, t.z, t.load); t.load = 0; }
      },
      get load() { return T.tines.reduce((a, t) => a + t.load, 0); },
    };
    return T;
  };

  // one step of a tine's tip at (px, pz) moving along (ux, uz)
  function cone(t, px, pz, ux, uz, r, yb, slope) {
    const { h } = S;
    const ci = Math.floor(px / DX), cj = Math.floor(pz / DX), rr = Math.ceil(r / DX) + 1;
    let moved = 0;
    for (let j = cj - rr; j <= cj + rr; j++) {
      if (j < 0 || j >= NZ) continue;
      for (let i = ci - rr; i <= ci + rr; i++) {
        if (i < 0 || i >= NX) continue;
        const c = i + j * NX;
        if (S.mat[c]) continue;
        const cx = (i + 0.5) * DX - px, cz = (j + 0.5) * DX - pz;
        const d2 = cx * cx + cz * cz;
        if (d2 > r * r) continue;
        const d = Math.sqrt(d2);
        const zb = yb + d * slope;
        const e = h[c] - zb;
        if (e <= 0) continue;
        h[c] = zb;
        moved += e;
        // where it goes: off to the side it sits on, or ahead of the tine if it is dead in front
        const lat = -cx * uz + cz * ux, along = cx * ux + cz * uz;
        const side = Math.abs(lat) / r;
        const ahead = along > 0 ? Math.max(0, 1 - side / 0.35) : 0;
        const sgn = lat >= 0 ? 1 : -1;
        const off = r + DX * 0.5 + Math.random() * Math.random() * r * 0.9;
        const toSide = e * (1 - ahead);
        if (toSide > 0) {
          const qx = px + ux * Math.max(along, 0) - uz * sgn * off, qz = pz + uz * Math.max(along, 0) + ux * sgn * off;
          t.load += deposit(qx, qz, toSide);
        }
        t.load += e * ahead;
      }
    }
    // the heap pushed ahead spills off both sides as it goes
    if (t.load > 0) {
      const bleed = t.load * 0.05;
      t.load -= bleed;
      const off = r + DX * 0.8;
      t.load += deposit(px - uz * off, pz + ux * off, bleed * 0.5);
      t.load += deposit(px + uz * off, pz - ux * off, bleed * 0.5);
    }
    t.cut = (t.cut || 0) + moved;
    S.cutVolume = (S.cutVolume || 0) + moved;
    S.touch(ci - rr - 8, cj - rr - 8, ci + rr + 8, cj + rr + 8);   // the ridges land up to a tooth's width out
  }

  // leave a volume as a little gaussian heap on the nearest gravel
  function spill(x, z, v) {
    const R = 4, cells = [];
    const ci = Math.floor(x / DX), cj = Math.floor(z / DX);
    let wsum = 0;
    for (let j = cj - R; j <= cj + R; j++) for (let i = ci - R; i <= ci + R; i++) {
      if (i < 0 || j < 0 || i >= NX || j >= NZ || solid(id(i, j))) continue;
      const w = Math.exp(-((i - ci) ** 2 + (j - cj) ** 2) / 5);
      cells.push(id(i, j), w); wsum += w;
    }
    if (!wsum) { S.lost = (S.lost || 0) + v; return; }   // only possible deep inside a stone
    for (let k = 0; k < cells.length; k += 2) S.h[cells[k]] += v * cells[k + 1] / wsum;
    S.touch(ci - R, cj - R, ci + R, cj + R);
  }
  S.spill = spill;

  // A smoothing board: its lower edge levels to `level`, filling hollows from what it carries.
  S.board = (level = 0) => {
    const L = TOOLS.board.length;
    const B = {
      load: 0, last: null, level, angle: 0,
      move(x, z, angle) {
        B.angle = angle;
        if (!B.last) { B.last = [x, z]; return; }
        const sx = x - B.last[0], sz = z - B.last[1], sl = Math.hypot(sx, sz);
        if (sl < DX * 0.25) return;
        const ux = sx / sl, uz = sz / sl;
        const steps = Math.ceil(sl / (DX * 0.5));
        const bx = Math.cos(angle), bz = Math.sin(angle);
        for (let s = 1; s <= steps; s++) {
          const px = B.last[0] + sx * s / steps, pz = B.last[1] + sz * s / steps;
          // a line of cells under the edge
          const nseg = Math.ceil(L / (DX * 0.7));
          for (let q = 0; q <= nseg; q++) {
            const o = (q / nseg - 0.5) * L;
            const i = Math.floor((px + bx * o) / DX), j = Math.floor((pz + bz * o) / DX);
            if (i < 0 || j < 0 || i >= NX || j >= NZ) continue;
            const c = id(i, j);
            if (S.mat[c]) continue;
            const e = S.h[c] - B.level;
            if (e > 0) { S.h[c] = B.level; B.load += e; }
            else if (B.load > 0) { const f = Math.min(-e, B.load * 0.02); S.h[c] += f; B.load -= f; }
          }
          S.touch(Math.floor((px - L) / DX) - 2, Math.floor((pz - L) / DX) - 2, Math.ceil((px + L) / DX) + 2, Math.ceil((pz + L) / DX) + 2);
        }
        B.last = [x, z]; B.dir = [ux, uz];
      },
      // whatever is left in front of the board is left as a low berm along it
      end() {
        if (!B.last || B.load <= 0) return;
        const [x, z] = B.last, d = B.dir || [0, 1];
        const bx = Math.cos(B.angle), bz = Math.sin(B.angle), n = 24;
        let rest = B.load;
        for (let q = 0; q < n; q++) {
          const o = (q / (n - 1) - 0.5) * L * 0.95;
          rest -= B.load / n - deposit(x + bx * o + d[0] * DX * 2, z + bz * o + d[1] * DX * 2, B.load / n);
        }
        if (rest > 1e-12) spill(x, z, rest);
        B.load = 0;
        S.touch(Math.floor((x - L) / DX) - 4, Math.floor((z - L) / DX) - 4, Math.ceil((x + L) / DX) + 4, Math.ceil((z + L) / DX) + 4);
      },
    };
    return B;
  };

  // ---------------- stones and moss ----------------
  // A stone is a rounded, faceted lump whose surface is a height over its footprint, so the same
  // function shapes its mesh, its footprint in the bed, and the shadows it casts.
  S.stoneShape = (st) => {
    const R = rng(st.seed);
    const lobes = [0, 1, 2, 3].map(() => [R() * 6.28, 0.04 + R() * 0.07, 2 + (R() * 3 | 0)]);
    const planes = [0, 1, 2, 3, 4].map(() => { const a = R() * 6.28, t = 0.35 + R() * 0.5; return [Math.cos(a) * t, Math.sin(a) * t, 0.75 + R() * 0.3]; });
    st.tilt = st.tilt || [(R() - 0.5) * 0.3, (R() - 0.5) * 0.3];
    // footprint radius at angle a (stone-local), and surface height at local (u, v) in metres
    st.radius = (a) => {
      let s = 1;
      for (const [ph, amp, k] of lobes) s += amp * Math.cos(k * a + ph);
      const c = Math.cos(a), sn = Math.sin(a);
      return s / Math.sqrt((c / st.rx) ** 2 + (sn / st.rz) ** 2);
    };
    st.height = (u, v) => {
      const a = Math.atan2(v, u), rho = Math.hypot(u, v) / st.radius(a);
      if (rho >= 1) return -st.embed;
      const p = st.p || 2.6;
      let y = Math.pow(1 - Math.pow(rho, p), 1 / p);
      // flat facets where cutting planes cross the dome
      for (const [px, pz, c] of planes) y = Math.min(y, c - (u / st.rx) * px - (v / st.rz) * pz);
      y *= 1 + st.tilt[0] * u / st.rx + st.tilt[1] * v / st.rz;
      return Math.max(-st.embed, y * (st.H + st.embed) - st.embed);
    };
    return st;
  };
  const toLocal = (st, x, z) => {
    const c = Math.cos(st.rot), s = Math.sin(st.rot), dx = x - st.x, dz = z - st.z;
    return [dx * c + dz * s, -dx * s + dz * c];
  };
  S.stoneTop = (st, x, z) => { const [u, v] = toLocal(st, x, z); return st.height(u, v); };
  const reach = st => Math.max(st.rx, st.rz) * 1.25;

  // which cells a stone covers (its outline at gravel level)
  function stoneCells(st, fn) {
    const R = reach(st);
    const i0 = Math.floor((st.x - R) / DX), i1 = Math.ceil((st.x + R) / DX), j0 = Math.floor((st.z - R) / DX), j1 = Math.ceil((st.z + R) / DX);
    for (let j = Math.max(j0, 0); j <= Math.min(j1, NZ - 1); j++) for (let i = Math.max(i0, 0); i <= Math.min(i1, NX - 1); i++) {
      const [u, v] = toLocal(st, (i + 0.5) * DX, (j + 0.5) * DX);
      const a = Math.atan2(v, u), rho = Math.hypot(u, v) / st.radius(a);
      if (rho < 1) fn(id(i, j), i, j, st.height(u, v));
    }
    return [i0, j0, i1, j1];
  }
  // can it go here? not over another stone, and clear of the bed's edge
  S.canPlace = (st, x, z, rot) => {
    const probe = { ...st, x, z, rot };
    const m = 0.03;
    if (x - reach(st) < m || z - reach(st) < m || x + reach(st) > W - m || z + reach(st) > D - m) return false;
    let ok = true;
    stoneCells(probe, k => { if (S.mat[k] === MAT.STONE) ok = false; });
    return ok;
  };
  // set a stone down, pressing it into the gravel: what was under it rises as a rim around it
  S.placeStone = (st, x, z, rot, { rim = true } = {}) => {
    st.x = x; st.z = z; st.rot = rot;
    let vol = 0;
    const b = stoneCells(st, (k, i, j, top) => {
      if (S.h[k] > -SINK && S.mat[k] !== MAT.STONE) { vol += S.h[k] + SINK; S.h[k] = -SINK; }
      S.mat[k] = MAT.STONE; S.top[k] = Math.max(top, 0.001);
    });
    if (!S.stones.includes(st)) S.stones.push(st);
    if (rim && vol > 0) {
      // the rim: a ring just outside the stone, thickest close in
      const cells = [];
      let wsum = 0;
      const R = reach(st) + 0.04;
      for (let j = Math.floor((z - R) / DX); j <= Math.ceil((z + R) / DX); j++) for (let i = Math.floor((x - R) / DX); i <= Math.ceil((x + R) / DX); i++) {
        if (i < 0 || j < 0 || i >= NX || j >= NZ) continue;
        const k = id(i, j);
        if (S.mat[k]) continue;
        const [u, v] = toLocal(st, (i + 0.5) * DX, (j + 0.5) * DX);
        const d = Math.hypot(u, v) - st.radius(Math.atan2(v, u));
        if (d < 0 || d > 0.04) continue;
        const w = Math.exp(-d / 0.012);
        cells.push(k, w); wsum += w;
      }
      if (wsum) for (let q = 0; q < cells.length; q += 2) S.h[cells[q]] += vol * cells[q + 1] / wsum;
      else S.lost = (S.lost || 0) + vol;
    } else if (!rim) S.seedVolumeChange = (S.seedVolumeChange || 0) - vol;
    S.touch(b[0] - 16, b[1] - 16, b[2] + 16, b[3] + 16);
    return st;
  };
  // lift a stone: its bed is left as a hollow, which the gravel around then slumps into
  S.liftStone = (st) => {
    const b = stoneCells(st, k => { if (S.mat[k] === MAT.STONE) { S.mat[k] = MAT.GRAVEL; S.top[k] = 0; } });
    // moss it was set on died under it; that ground is gravel now
    S.stones.splice(S.stones.indexOf(st), 1);
    S.touch(b[0] - 4, b[1] - 4, b[2] + 4, b[3] + 4);
  };
  S.stoneAt = (x, z) => {
    for (const st of S.stones) { const [u, v] = toLocal(st, x, z); if (Math.hypot(u, v) < st.radius(Math.atan2(v, u)) * 1.05) return st; }
    return null;
  };

  // moss pads: low cushions around the stones' feet, solid to the gravel
  S.moss = [];
  function restoreMoss(m) {
    const R = m.r * 1.3;
    for (let j = Math.floor((m.z - R) / DX); j <= Math.ceil((m.z + R) / DX); j++) for (let i = Math.floor((m.x - R) / DX); i <= Math.ceil((m.x + R) / DX); i++) {
      if (i < 0 || j < 0 || i >= NX || j >= NZ) continue;
      const k = id(i, j);
      if (S.mat[k] === MAT.STONE) continue;
      const x = (i + 0.5) * DX, z = (j + 0.5) * DX, a = Math.atan2(z - m.z, x - m.x);
      const edge = m.r * (1 + 0.12 * Math.sin(2 * a + m.seed) + 0.09 * Math.sin(5 * a + m.seed * 2.3) + 0.05 * Math.sin(11 * a + m.seed * 4.1) + 0.03 * Math.sin(23 * a + m.seed * 7.7));
      const d = Math.hypot(x - m.x, z - m.z) / edge;
      if (d >= 1) continue;
      if (S.mat[k] === MAT.GRAVEL && m.applied) continue;   // only re-mark cells that were moss
      S.mat[k] = MAT.MOSS;
      S.top[k] = Math.max(S.top[k], 0.006 + 0.018 * Math.pow(1 - d * d, 0.6));
    }
  }
  S.addMoss = (x, z, r, seed = 1) => {
    const m = { x, z, r, seed, applied: false };
    const R = r * 1.3;
    restoreMoss(m);
    m.applied = true;
    S.moss.push(m);
    S.touch(Math.floor((x - R) / DX), Math.floor((z - R) / DX), Math.ceil((x + R) / DX), Math.ceil((z + R) / DX));
    return m;
  };

  // total gravel, as cell-heights (multiply by DX² for cubic metres); tools' loads included
  S.total = (tools = []) => {
    let s = 0;
    for (let k = 0; k < N; k++) s += S.h[k];
    for (const t of tools) s += t.load || 0;
    return s + (S.lost || 0);
  };

  // ---------------- saving ----------------
  S.serialize = () => {
    // heights in 0.05 mm steps, delta-coded along rows so they compress well
    const q = new Int16Array(N);
    for (let j = 0; j < NZ; j++) { let prev = 0; for (let i = 0; i < NX; i++) { const k = id(i, j), v = Math.round(S.h[k] * 2e4); q[k] = v - prev; prev = v; } }
    return {
      h: q,
      stones: S.stones.map(s => ({ id: s.id, x: s.x, z: s.z, rot: s.rot })),
    };
  };
  S.restore = (data, stoneById) => {
    const q = data.h;
    if (!q || q.length !== N) return false;
    for (const st of S.stones.slice()) S.liftStone(st);
    for (let j = 0; j < NZ; j++) { let prev = 0; for (let i = 0; i < NX; i++) { const k = id(i, j); prev += q[k]; S.h[k] = prev / 2e4; } }
    for (const s of data.stones) { const st = stoneById(s.id); if (st) S.placeStone(st, s.x, s.z, s.rot, { rim: false }); }
    S.touch(0, 0, NX - 1, NZ - 1);
    return true;
  };

  return S;
}

// ---------------- a garden to start from ----------------
// Three stones with moss at their feet, the bed raked in long lines and rings around each group.
export const MOSS = [[0.80, 0.70, 0.2, 1.3], [1.72, 0.98, 0.15, 4.1]];
export const STONES = [
  { id: 'tall',  x: 0.70, z: 0.62, rx: 0.13, rz: 0.10, H: 0.36, embed: 0.03, p: 3.2, seed: 11, rot: 0.3 },
  { id: 'flat',  x: 0.93, z: 0.78, rx: 0.15, rz: 0.10, H: 0.09, embed: 0.02, p: 2.2, seed: 7,  rot: -0.4 },
  { id: 'round', x: 1.72, z: 0.98, rx: 0.12, rz: 0.11, H: 0.16, embed: 0.025, p: 2.0, seed: 23, rot: 1.1 },
];

// rings round each group [x, z, inner radius], drawn with three teeth: the gardener walks round once with a narrower rake
export const RINGS = [[0.80, 0.70, 0.27], [1.72, 0.98, 0.215]];
export const RING_SPEC = { ...TOOLS.rake, tines: 3 };
export const RING_BAND = (RING_SPEC.tines - 1) * RING_SPEC.spacing + 2 * RING_SPEC.r;

export function seedGarden(S) {
  const stones = STONES.map(s => S.stoneShape({ ...s }));
  for (const st of stones) S.placeStone(st, st.x, st.z, st.rot, { rim: false });
  for (const m of MOSS) S.addMoss(...m);
  // long lines down the whole bed, along x, a rake's width at a time
  const spec = TOOLS.rake;
  const band = spec.tines * spec.spacing;
  for (let zc = band / 2 + 0.01; zc - band / 2 < D - 0.03; zc += band) {   // the last pass runs partly off the bed
    const T = S.rake(spec);
    for (let x = 0.02; x <= W - 0.02; x += 0.01) T.move(x, zc, Math.PI / 2);
    T.end();
  }
  S.settle();
  // rings: first smooth the ground around each group (the gardener does this with a board), then
  // walk the rake round with its head along the radius
  for (const [cx, cz, r0] of RINGS) {
    const r1 = r0 + RING_BAND;
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
      const k = i + j * NX;
      if (S.mat[k]) continue;
      const d = Math.hypot((i + 0.5) * DX - cx, (j + 0.5) * DX - cz);
      if (d < r1 + 0.012) S.h[k] = 0;
    }
    S.touch(Math.floor((cx - r1) / DX), Math.floor((cz - r1) / DX), Math.ceil((cx + r1) / DX), Math.ceil((cz + r1) / DX));
    const T = S.rake(RING_SPEC);
    const rm = (r0 + r1) / 2;
    for (let a = 0; a <= Math.PI * 2 + 0.25; a += 0.004) T.move(cx + Math.cos(a) * rm, cz + Math.sin(a) * rm, a);
    T.end();
  }
  S.settle();
  S.dirty = { i0: 0, j0: 0, i1: NX - 1, j1: NZ - 1 };
  return stones;
}
