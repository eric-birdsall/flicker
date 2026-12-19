// Headless checks of the gravel model: node tools/sandtest.mjs
import { createGardener } from '../scenes/garden/gardener.js';
import { createSand, seedGarden, TOOLS, REPOSE, DX, NX, NZ, W, D, STONES } from '../scenes/garden/sand.js';

const TAN = Math.tan(REPOSE);
let failures = 0;
const check = (name, ok, detail) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); if (!ok) failures++; };
const mm = v => (v * 1000).toFixed(2) + ' mm';

// steepest slope anywhere between two gravel cells
function steepest(S) {
  let worst = 0;
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const k = i + j * NX; if (S.mat[k]) continue;
    for (const [di, dj, d] of [[1, 0, DX], [0, 1, DX], [1, 1, DX * Math.SQRT2], [1, -1, DX * Math.SQRT2]]) {
      const ii = i + di, jj = j + dj; if (ii >= NX || jj < 0 || jj >= NZ) continue;
      const q = ii + jj * NX; if (S.mat[q]) continue;
      worst = Math.max(worst, Math.abs(S.h[k] - S.h[q]) / d);
    }
  }
  return worst;
}
const stroke = (S, spec, pts, angleFn) => { const T = S.rake(spec); pts.forEach((p, n) => T.move(p[0], p[1], angleFn(p, n))); T.end(); return T; };
const line = (x0, z0, x1, z1, step = 0.008) => { const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / step); return Array.from({ length: n + 1 }, (_, i) => [x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n]); };

// 1. a single tine across a flat bed: a V groove with a ridge each side, nothing steeper than 38°
{
  const S = createSand();
  stroke(S, TOOLS.tine, line(0.3, 0.8, 2.1, 0.8), () => Math.PI / 2);
  S.settle();
  const i = Math.floor(1.2 / DX), prof = [];
  for (let j = Math.floor(0.76 / DX); j <= Math.floor(0.84 / DX); j++) prof.push(S.h[i + j * NX]);
  const min = Math.min(...prof), max = Math.max(...prof), jmin = prof.indexOf(min);
  const left = Math.max(...prof.slice(0, jmin)), right = Math.max(...prof.slice(jmin));
  console.log('      cross-section (mm):', prof.map(v => (v * 1000).toFixed(1)).join(' '));
  check('single tine cuts a groove', min < -0.0055, 'bottom ' + mm(min));
  check('ridges either side', left > 0.002 && right > 0.002, `ridges ${mm(left)} / ${mm(right)}`);
  check('slopes hold at the angle of repose', steepest(S) <= TAN * 1.02, `steepest ${(Math.atan(steepest(S)) * 180 / Math.PI).toFixed(1)}°`);
  void max;
}

// 2. mass is conserved through a thousand random strokes, boards and stone moves
{
  const S = createSand();
  const stones = seedGarden(S);
  const start = S.total();
  let r = 12345; const rnd = () => ((r = (r * 1103515245 + 12345) >>> 0) / 4294967296);
  let movedStones = 0;
  for (let n = 0; n < 1000; n++) {
    const kind = rnd();
    const x0 = 0.1 + rnd() * (W - 0.2), z0 = 0.1 + rnd() * (D - 0.2), a = rnd() * 6.28, len = 0.05 + rnd() * 0.5, curl = (rnd() - 0.5) * 6;
    const pts = []; let x = x0, z = z0, h = a;
    for (let s = 0; s < len / 0.01; s++) { pts.push([x, z]); h += curl * 0.01; x += Math.cos(h) * 0.01; z += Math.sin(h) * 0.01; }
    if (kind < 0.6) stroke(S, [TOOLS.rake, TOOLS.fine, TOOLS.tine][n % 3], pts, (p, i) => (i ? Math.atan2(p[1] - pts[i - 1][1], p[0] - pts[i - 1][0]) : a) + Math.PI / 2);
    else if (kind < 0.9) { const B = S.board(0); pts.forEach((p, i) => B.move(p[0], p[1], (i ? Math.atan2(p[1] - pts[i - 1][1], p[0] - pts[i - 1][0]) : a) + Math.PI / 2)); B.end(); }
    else {
      const st = stones[n % stones.length];
      const nx = 0.3 + rnd() * (W - 0.6), nz = 0.3 + rnd() * (D - 0.6);
      S.liftStone(st);
      if (S.canPlace(st, nx, nz, st.rot)) { S.placeStone(st, nx, nz, st.rot); movedStones++; }
      else S.placeStone(st, st.x, st.z, st.rot);
    }
    S.relax(6);
  }
  S.settle(2000);
  const end = S.total(), moved = S.cutVolume;
  check('gravel is conserved over 1000 random strokes', Math.abs(end - start) < 1e-5 * moved,
    `drift ${((end - start) * DX * DX * 1e9).toFixed(3)} mm³ of ${(moved * DX * DX * 1e6).toFixed(0)} cm³ moved; ${movedStones} stone moves`);
  const st = steepest(S);
  check('everything settles to 40° or less', st <= TAN * 1.03, `steepest ${(Math.atan(st) * 180 / Math.PI).toFixed(1)}°`);
}

// 3. raking across an old groove reworks it: under each new tooth it is cut away, and between them
//    the new ridges spill into it (gravel between wide teeth mostly passes through, so traces remain)
{
  const S = createSand();
  stroke(S, TOOLS.tine, line(0.3, 0.8, 2.1, 0.8), () => Math.PI / 2);
  S.settle();
  const deep = x => { let m = 0; for (let z = 0.785; z <= 0.815; z += DX / 2) m = Math.min(m, S.gravelAt(x, z)); return m; };
  const before = deep(1.2 + 0.0325);
  stroke(S, TOOLS.rake, line(1.2, 0.3, 1.2, 1.3), () => 0);
  S.settle();
  const sp = TOOLS.rake.spacing, mids = [];
  for (let k = -3; k < 3; k++) mids.push(deep(1.2 + (k + 0.5) * sp));
  const mean = mids.reduce((p, q) => p + q, 0) / mids.length;
  check('crossing strokes partly fill the old groove between the new teeth', mean > before * 0.85 && Math.abs(deep(0.6) - before) < 2e-4,
    `old groove ${mm(before)}, between new teeth ${mm(mean)}, untouched ${mm(deep(0.6))}`);
}

// 4. one tine walked round a stone leaves an even ring
{
  const S = createSand();
  const st = S.stoneShape({ ...STONES[2], x: 1.2, z: 0.8 });
  S.placeStone(st, 1.2, 0.8, 0, { rim: false });
  const R = 0.25, pts = [];
  for (let a = 0; a <= Math.PI * 2 + 0.2; a += 0.01) pts.push([1.2 + Math.cos(a) * R, 0.8 + Math.sin(a) * R]);
  stroke(S, TOOLS.tine, pts, (p, i) => i);
  S.settle();
  const depths = [];
  for (let a = 0.3; a < Math.PI * 2; a += 0.2) {
    let m = 0; for (let d = -0.008; d <= 0.008; d += DX / 2) m = Math.min(m, S.gravelAt(1.2 + Math.cos(a) * (R + d), 0.8 + Math.sin(a) * (R + d)));
    depths.push(m);
  }
  const mean = depths.reduce((p, q) => p + q, 0) / depths.length, sd = Math.sqrt(depths.reduce((p, q) => p + (q - mean) ** 2, 0) / depths.length);
  check('a ring round a stone is even', sd < 0.0012 && mean < -0.005, `depth ${mm(mean)} ± ${mm(sd)}`);
}

// 5. a stone pressed in raises a rim; lifted, it leaves a hollow that slumps
{
  const S = createSand();
  const st = S.stoneShape({ ...STONES[0], x: 1.2, z: 0.8 });
  const t0 = S.total();
  S.placeStone(st, 1.2, 0.8, 0);
  S.settle();
  const rim = Math.max(...[0, 1, 2, 3, 4, 5].map(a => S.gravelAt(1.2 + Math.cos(a) * (st.radius(a) + 0.01), 0.8 + Math.sin(a) * (st.radius(a) + 0.01))));
  S.liftStone(st); S.settle(3000);
  const hollow = S.gravelAt(1.2, 0.8);
  check('setting a stone pushes up a rim, lifting it leaves a hollow', rim > 0.003 && hollow < -0.005 && Math.abs(S.total() - t0) * DX * DX < 1e-9,
    `rim ${mm(rim)}, hollow ${mm(hollow)}, steepest ${(Math.atan(steepest(S)) * 180 / Math.PI).toFixed(1)}°`);
}

// 6. cost of raking: a 6-tine rake moving at 30 cm/s, settled each frame
{
  const S = createSand();
  seedGarden(S);
  const T = S.rake(TOOLS.rake);
  const t0 = performance.now();
  let frames = 0;
  for (let x = 0.2; x < 2.2; x += 0.005) { T.move(x, 0.4 + 0.1 * Math.sin(x * 4), Math.PI / 2 + 0.4 * Math.cos(x * 4)); S.relax(6); frames++; }
  T.end();
  const ms = (performance.now() - t0) / frames;
  check('raking costs under 2 ms a frame', ms < 2, ms.toFixed(2) + ' ms');
  const t1 = performance.now(); const S2 = createSand(); seedGarden(S2);
  console.log(`      seeding the garden: ${(performance.now() - t1).toFixed(0)} ms`);
}

// 7. the gardener puts a ruined garden back: lines, rings and all, without making or losing gravel
{
  const S = createSand(), stones = seedGarden(S), G = createGardener(S);
  const fresh = S.h.slice();
  const off = () => { let s = 0, n = 0; for (let k = 0; k < fresh.length; k++) if (!S.mat[k]) { s += (S.h[k] - fresh[k]) ** 2; n++; } return Math.sqrt(s / n); };
  const run = () => { G.start(); let t = 0, worst = 0; while (G.busy && t < 1200) { const a = performance.now(); G.step(1 / 60); S.relax(10); worst = Math.max(worst, performance.now() - a); t += 1 / 60; } S.settle(); return [t, worst]; };
  let r = 99; const rnd = () => ((r = (r * 1103515245 + 12345) >>> 0) / 4294967296);
  for (let n = 0; n < 60; n++) {
    const x = rnd() * W, z = rnd() * D, pts = line(x, z, rnd() * W, rnd() * D);
    stroke(S, [TOOLS.rake, TOOLS.fine, TOOLS.tine][n % 3], pts, () => n); S.relax(6);
  }
  S.settle(); G.damageAll();
  const before = off(), t0 = S.total(), [t, worst] = run(), after = off();
  check('the gardener restores a ruined garden', after < before * 0.25 && !G.bad.size, `rms off fresh ${mm(before)} → ${mm(after)} in ${t.toFixed(0)} s, slowest frame ${worst.toFixed(1)} ms`);
  check('and conserves the gravel', Math.abs(S.total() - t0) * DX * DX < 1e-8, `drift ${((S.total() - t0) * DX * DX * 1e9).toFixed(2)} mm³`);

  stroke(S, TOOLS.tine, line(0.2, 0.2, 0.6, 0.2), () => 0); G.damage(0.4, 0.2, 0.02);
  const some = [...G.bad].join(' '), [t2] = run();
  check('a small scratch is a small job', t2 < t * 0.5 && off() < before * 0.25, `${some}: ${t2.toFixed(0)} s, rms ${mm(off())}`);

  // stones anywhere, interrupted anywhere
  let bad = 0, longest = 0;
  for (let n = 0; n < 4; n++) {
    for (const st of stones) { S.liftStone(st); let x, z; do { x = rnd() * W; z = rnd() * D; } while (!S.canPlace(st, x, z, st.rot)); S.placeStone(st, x, z, st.rot); }
    G.damageAll(); G.start(); for (let i = 0; i < 60 * 30 * rnd(); i++) { G.step(1 / 60); S.relax(10); } G.stop(n % 2 === 0);
    const [tt] = run(); longest = Math.max(longest, tt);
    if (G.busy || G.bad.size || S.h.some(v => !(Math.abs(v) < 0.08))) bad++;
  }
  check('it copes with stones anywhere', !bad && Math.abs(S.total() - t0) * DX * DX < 1e-8, `longest ${longest.toFixed(0)} s, ${bad} unfinished`);
}
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
