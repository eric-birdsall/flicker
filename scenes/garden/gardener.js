// The gardener: puts a disturbed garden right, slowly, with the same rake the player uses.
//
// The garden is a set of areas: straight bands a rake's width deep, and a disc of rings round each group
// of stones, wherever the stones stand now. Raking marks the areas it crosses as untidy; the gardener
// works through those and leaves the rest alone.
//   - Bands: the gravel just ahead of the teeth is drawn level, then the teeth cut their lines. Where a
//     stone is in the way the rake lifts over it, and a narrower one fills in beside it.
//   - Discs: a board is walked round to level them, then a three-toothed rake draws the rings.
// Levelling takes what stands above the bed's mean height and fills hollows with it, so gravel is
// conserved: what is in hand at the end (next to nothing) is spread over the whole bed.
import { TOOLS, MAT, RINGS, RING_SPEC, RING_BAND, STONES, W, D, NX, NZ, DX } from './sand.js';

const RAKE = TOOLS.rake, BAND = RAKE.tines * RAKE.spacing;
export const BANDS = [];
for (let z = BAND / 2 + 0.01; z - BAND / 2 < D - 0.03; z += BAND) BANDS.push(z);
const SPEED = { line: 0.19, board: 0.26, ring: 0.16, carry: 0.6 };   // m/s: unhurried
const LEAD = 0.035;                                // how far ahead of the teeth the gravel is level
const REST = { x: W * 0.85, z: D + 1.0, y: 0.55 };   // where tools are kept: on the veranda, out of view
const ease = t => t * t * (3 - 2 * t);

export function createGardener(S) {
  const tool = {
    kind: 'rake', spec: RAKE, length: 0, x: REST.x, z: REST.z, angle: Math.PI / 2, dir: [1, 0], pull: [0, 0],
    lift: REST.y, ref: 0, down: false, stroke: null, pressure: 1, speed: 0, half: 0, seen: false,
  };
  const bad = new Set();       // untidy areas: 'b0'… for bands, 'g0'… for groups
  let groups = findGroups(), job = null, level = 0, store = 0;

  // ---------------- what there is to rake ----------------
  function findGroups() {
    const home = STONES.every(h => S.stones.some(s => s.id === h.id && Math.hypot(s.x - h.x, s.z - h.z) < 0.003 && Math.abs(s.rot - h.rot) < 0.02));
    if (home) return RINGS.map(([x, z, r0]) => ({ x, z, r0, r1: r0 + RING_BAND }));
    const c = S.moss.map(m => ({ x: m.x, z: m.z, r0: m.r * 1.2 + 0.015 }));
    for (const st of S.stones) {
      let r = 0;
      for (let a = 0; a < 6.28; a += 0.1) r = Math.max(r, st.radius(a));
      c.push({ x: st.x, z: st.z, r0: r + 0.015 });
    }
    // things standing too close to walk between share one set of rings
    for (let again = true; again;) {
      again = false;
      for (let i = 0; i < c.length && !again; i++) for (let j = i + 1; j < c.length && !again; j++) {
        const a = c[i], b = c[j], d = Math.hypot(b.x - a.x, b.z - a.z);
        if (d >= a.r0 + b.r0) continue;
        const r = Math.max(a.r0, b.r0, (d + a.r0 + b.r0) / 2);
        const t = d < 1e-6 || r === a.r0 ? 0 : r === b.r0 ? 1 : (r - a.r0) / d;
        c[i] = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, r0: r };
        c.splice(j, 1); again = true;
      }
    }
    return c.map(g => ({ ...g, r1: g.r0 + RING_BAND }));
  }
  const crosses = (b, g) => Math.abs(BANDS[b] - g.z) < BAND / 2 + g.r1;
  function damage(x, z, r) {
    let inside = false;
    groups.forEach((g, n) => {
      const d = Math.hypot(x - g.x, z - g.z);
      if (d - r < g.r1) bad.add('g' + n);
      if (d + r < g.r1) inside = true;
    });
    if (!inside) BANDS.forEach((zc, b) => { if (Math.abs(z - zc) < BAND / 2 + r) bad.add('b' + b); });
  }
  function damageAll() {       // also when stones have moved, since the rings move with them
    groups = findGroups(); bad.clear();
    BANDS.forEach((_, b) => bad.add('b' + b)); groups.forEach((_, n) => bad.add('g' + n));
  }

  // ---------------- planning ----------------
  // Split a pass of an n-toothed rake into strokes that keep every tooth on open gravel: the biggest block
  // of teeth × distance first, then whatever is left over. `need` says where a tooth has work to do.
  function strokes(path, len, spec, need, margin) {
    const n = spec.tines, ds = 0.01, m = Math.floor(len / ds) + 1;
    const free = [], todo = [];
    for (let k = 0; k < n; k++) {
      free.push(new Uint8Array(m)); todo.push(new Uint8Array(m));
      for (let q = 0; q < m; q++) {
        const p = path(q * ds), o = (k - (n - 1) / 2) * spec.spacing;
        const x = p.x + Math.cos(p.angle) * o, z = p.z + Math.sin(p.angle) * o;
        free[k][q] = open(x, z, margin) ? 1 : 0;
        todo[k][q] = free[k][q] && need(x, z) ? 1 : 0;
      }
    }
    const out = [];
    for (;;) {
      let best = null;
      for (let k0 = 0; k0 < n; k0++) for (let k1 = k0; k1 < n; k1++) {
        let first = -1, last = -1, work = 0;
        for (let q = 0; q <= m; q++) {
          let ok = q < m, w = 0;
          for (let k = k0; ok && k <= k1; k++) { ok = !!free[k][q]; w += ok ? todo[k][q] : 0; }
          if (ok) { if (w) { if (first < 0) first = q; last = q; work += w; } continue; }
          if (first >= 0 && last - first >= 5 && (!best || work > best.work)) best = { k0, k1, q0: first, q1: last, work };
          first = last = -1; work = 0;
        }
      }
      if (!best || best.work < 8) break;
      for (let k = best.k0; k <= best.k1; k++) todo[k].fill(0, best.q0, best.q1 + 1);
      // run on a little past each end, so strokes that meet rake over one another's ends
      const clear = q => { for (let k = best.k0; k <= best.k1; k++) if (!free[k][q]) return false; return true; };
      for (let e = 0; e < 4 && best.q0 > 0 && clear(best.q0 - 1); e++) best.q0--;
      for (let e = 0; e < 4 && best.q1 < m - 1 && clear(best.q1 + 1); e++) best.q1++;
      out.push({ ...best, s0: best.q0 * ds, s1: best.q1 * ds, off: ((best.k0 + best.k1) / 2 - (n - 1) / 2) * spec.spacing,
        spec: { ...spec, tines: best.k1 - best.k0 + 1 } });
    }
    return out;
  }
  function open(x, z, r) {
    if (x < r || z < r || x > W - r || z > D - r) return false;
    for (const [a, b] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) {
      const i = Math.min(NX - 1, Math.floor((x + a) / DX)), j = Math.min(NZ - 1, Math.floor((z + b) / DX));
      if (S.mat[i + j * NX] !== MAT.GRAVEL) return false;
    }
    return true;
  }

  function plan() {
    const list = [];
    BANDS.forEach((zc, b) => {
      if (!bad.has('b' + b)) return;
      groups.forEach((g, n) => { if (crosses(b, g)) bad.add('g' + n); });   // its lines run into those rings
      const back = b % 2 === 1;      // up and down, like mowing
      const path = s => ({ x: back ? W - 0.02 - s : 0.02 + s, z: zc, angle: Math.PI / 2, dir: [back ? -1 : 1, 0] });
      const need = (x, z) => !groups.some(g => Math.hypot(x - g.x, z - g.z) < g.r1 - 0.03);
      const top = RAKE.tines - 1;
      for (const st of strokes(path, W - 0.04, RAKE, need, RAKE.r)) {
        // level up to the ridge shared with the neighbour, and past it if the neighbour is still to do
        const side = (edge, nb) => !edge ? RAKE.spacing / 2 : nb > b && bad.has('b' + nb) ? RAKE.spacing - RAKE.r : RAKE.r;
        const t0 = zc + (st.k0 - top / 2) * RAKE.spacing, t1 = zc + (st.k1 - top / 2) * RAKE.spacing;
        // and right up to the timber where there is no room for another tooth
        const z0 = t0 - RAKE.spacing < RAKE.r ? 0 : t0 - side(st.k0 === 0, b - 1);
        const z1 = t1 + RAKE.spacing > D - RAKE.r ? D : t1 + side(st.k1 === top, b + 1);
        list.push({ ...st, area: 'b' + b, kind: 'rake', speed: SPEED.line, path, order: 10 - st.spec.tines,
          level(a, s, first) { const u = path(first ? a - LEAD : a + LEAD).x, v = path(s + LEAD).x; levelRect(Math.min(u, v), z0, Math.max(u, v), z1); } });
      }
    });
    groups.forEach((g, n) => {
      if (!bad.has('g' + n)) return;
      const rm = (g.r0 + g.r1) / 2, turn = extra => (Math.PI * 2 + extra) * rm;
      const path = s => { const a = s / rm; return { x: g.x + Math.cos(a) * rm, z: g.z + Math.sin(a) * rm, angle: a, dir: [-Math.sin(a), Math.cos(a)] }; };
      list.push({ area: 'g' + n, kind: 'board', spec: null, length: g.r1 - g.r0 + 0.012, off: 0.006, s0: 0, s1: turn(0.05), speed: SPEED.board, path, order: 20,
        level(a, s) { levelSector(g, a / rm, s / rm); } });
      for (const st of strokes(path, turn(0.25), RING_SPEC, () => true, RING_SPEC.r * 0.5))
        list.push({ ...st, area: 'g' + n, kind: 'rake', speed: SPEED.ring, path, order: 40 - st.spec.tines });
    });
    return list.sort((a, b) => a.order - b.order);   // sort is stable: within a tool, in the order planned
  }

  // ---------------- levelling ----------------
  function flat(i, j) {
    if (i < 0 || j < 0 || i >= NX || j >= NZ) return;
    const k = i + j * NX;
    if (S.mat[k]) return;
    store += S.h[k] - level; S.h[k] = level;
  }
  function levelRect(x0, z0, x1, z1) {
    const i0 = Math.floor(x0 / DX), i1 = Math.floor(x1 / DX), j0 = Math.round(z0 / DX), j1 = Math.round(z1 / DX);
    for (let j = j0; j < j1; j++) for (let i = i0; i <= i1; i++) flat(i, j);
    S.touch(i0, j0, i1, j1);
  }
  function levelSector(g, a0, a1) {
    const R = g.r1 + 0.012, n = Math.max(1, Math.ceil((a1 - a0) * R / (DX * 0.5)));
    for (let q = 1; q <= n; q++) {
      const a = a0 + (a1 - a0) * q / n, c = Math.cos(a), s = Math.sin(a);
      for (let r = 0; r < R; r += DX * 0.5) flat(Math.floor((g.x + c * r) / DX), Math.floor((g.z + s * r) / DX));
      const ex = g.x + c * R, ez = g.z + s * R;
      S.touch(Math.floor(Math.min(g.x, ex) / DX), Math.floor(Math.min(g.z, ez) / DX), Math.ceil(Math.max(g.x, ex) / DX), Math.ceil(Math.max(g.z, ez) / DX));
    }
  }
  function spread() {
    if (!store) return;
    let n = 0;
    for (let k = 0; k < S.mat.length; k++) if (!S.mat[k]) n++;
    for (let k = 0; k < S.mat.length; k++) if (!S.mat[k]) S.h[k] += store / n;
    store = 0;
    S.dirty = { i0: 0, j0: 0, i1: NX - 1, j1: NZ - 1 };
  }

  // ---------------- moving ----------------
  // the height a head must be lifted to so it clears what stands under it
  function clearance(x, z, angle, half) {
    let top = 0;
    for (let o = -half; o <= half + 1e-6; o += Math.max(half / 8, 0.01)) {
      const px = x + Math.cos(angle) * o, pz = z + Math.sin(angle) * o;
      if (px < 0 || pz < 0 || px > W || pz > D) { top = Math.max(top, pz > D + 0.2 ? 0.5 : 0.04); continue; }
      const i = Math.min(NX - 1, Math.floor(px / DX)), j = Math.min(NZ - 1, Math.floor(pz / DX)), k = i + j * NX;
      if (S.mat[k]) top = Math.max(top, S.top[k]);
    }
    return top;
  }
  const lean = (dir, dt) => { const k = 1 - Math.exp(-dt / 0.35); tool.pull[0] += (dir[0] - tool.pull[0]) * k; tool.pull[1] += (dir[1] - tool.pull[1]) * k; };
  function* raise(to, dir) {
    const from = tool.lift, T = 0.35 + Math.abs(to - from) * 1.2;
    for (let t = 0; t < T;) { const dt = yield; t += dt; tool.lift = from + (to - from) * ease(Math.min(1, t / T)); lean(dir, dt); }
  }
  // lift, carry across and (unless it is being put away) set down
  function* carry(p, away = false) {
    const { x, z, angle } = tool, L = Math.hypot(p.x - x, p.z - z);
    let turn = (p.angle - angle) % Math.PI;        // the bar looks the same either way round
    if (turn > Math.PI / 2) turn -= Math.PI; else if (turn < -Math.PI / 2) turn += Math.PI;
    let top = 0;
    for (let q = 0; q <= 40; q++) top = Math.max(top, clearance(x + (p.x - x) * q / 40, z + (p.z - z) * q / 40, angle + turn * q / 40, tool.half));
    yield* raise(Math.max(top + 0.05, away ? REST.y : 0), p.dir);
    const T = Math.max(0.6, L / SPEED.carry);
    for (let t = 0; t < T;) {
      const dt = yield; t += dt;
      const e = ease(Math.min(1, t / T));
      tool.x = x + (p.x - x) * e; tool.z = z + (p.z - z) * e; tool.angle = angle + turn * e;
      lean(p.dir, dt);
    }
    if (!away) yield* raise(0, p.dir);
  }
  const putAway = () => carry({ x: REST.x, z: REST.z, angle: 0, dir: [0, 0.3] }, true);

  function* work(list) {
    const left = {};
    for (const st of list) left[st.area] = (left[st.area] || 0) + 1;
    for (const st of list) {
      const half = st.kind === 'board' ? st.length / 2 : (st.spec.tines - 1) * st.spec.spacing / 2 + st.spec.r + 0.02;
      if (!tool.seen || tool.kind !== st.kind || Math.abs(tool.half - half) > 1e-6) {   // fetch the right tool
        if (tool.seen) yield* putAway();
        Object.assign(tool, { kind: st.kind, spec: st.spec, length: st.length || 0, half, seen: true, x: REST.x, z: REST.z, angle: 0, lift: REST.y });
      }
      const at = s => { const p = st.path(s); return { ...p, x: p.x + Math.cos(p.angle) * st.off, z: p.z + Math.sin(p.angle) * st.off }; };
      let s = st.s0, p = at(s);
      yield* carry(p);
      tool.angle = p.angle; tool.down = true;
      if (st.kind === 'rake') tool.stroke = S.rake(st.spec);
      if (st.level) st.level(s, s, true);
      tool.stroke?.move(p.x, p.z, p.angle, 1);
      while (s < st.s1) {
        const dt = yield;
        tool.speed += (st.speed - tool.speed) * Math.min(1, dt * 4);
        const to = Math.min(st.s1, s + tool.speed * dt), n = Math.max(1, Math.ceil((to - s) / 0.006)), a = s;
        for (let q = 1; q <= n; q++) {
          const next = a + (to - a) * q / n;
          if (st.level) st.level(s, next, false);
          s = next; p = at(s);
          tool.stroke?.move(p.x, p.z, p.angle, 1);
        }
        tool.x = p.x; tool.z = p.z; tool.angle = p.angle; tool.dir = p.dir;
        lean(p.dir, dt);
        if (st.kind === 'board') { const c = clearance(p.x, p.z, p.angle, half); tool.lift += ((c ? c + 0.01 : 0) - tool.lift) * Math.min(1, dt * 10); }
      }
      endStroke();
      if (!--left[st.area]) bad.delete(st.area);
    }
    for (const a of [...bad]) if (!left[a]) bad.delete(a);   // nowhere a rake could reach
    spread();
    yield* putAway();
    tool.seen = false;
  }
  function endStroke() { tool.stroke?.end(); tool.stroke = null; tool.down = false; tool.speed = 0; }

  return {
    tool, bad, damage, damageAll,
    get groups() { return groups; },
    get busy() { return !!job; },
    // the stones have just been put where they are: find the groups, with these areas untidy (null: all)
    reset(areas) { damageAll(); if (areas) { for (const a of [...bad]) if (!areas.includes(a)) bad.delete(a); } },
    start() {
      if (!bad.size || (job && !job.leaving)) return;
      let sum = 0, n = 0;
      for (let k = 0; k < S.mat.length; k++) if (!S.mat[k]) { sum += S.h[k]; n++; }
      tool.ref = level = sum / n;
      job = { run: work(plan()), leaving: false }; job.run.next();
    },
    // stop where it is: the tool is carried off, or (now) gone at once because a hand has taken over
    stop(now = false) {
      if (!job) return;
      endStroke(); spread();
      if (now) { tool.seen = false; job = null; return; }
      if (job.leaving) return;
      job = { run: (function* () { yield* putAway(); tool.seen = false; })(), leaving: true }; job.run.next();
    },
    step(dt) { if (job && job.run.next(dt).done) job = null; },
  };
}
