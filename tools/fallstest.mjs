// Headless checks of the pool's current and its leaves: node tools/fallstest.mjs
import { POOL } from '../scenes/falls/terrain.js';
import { solveCurrent, currentAt, stepLeaf, wetAt, N } from '../scenes/falls/pool.js';

let failures = 0;
const check = (name, ok, detail) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); if (!ok) failures++; };

// a simple pool and outlet with one stone in the middle of the stream
const M = 256, bed = new Float32Array(M * M), STONE = [0.3, 6.5, 0.7];
for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
  const x = POOL.x0 + (i + 0.5) / M * POOL.size, z = POOL.z0 + (j + 0.5) / M * POOL.size;
  const pool = Math.hypot(x, z - 2.7) - 3.2, run = Math.max(Math.abs(x) - 2, 3 - z), s = Math.min(pool, run);
  bed[i + j * M] = Math.hypot(x - STONE[0], z - STONE[1]) < STONE[2] ? 0.5 : Math.max(-0.8, s * 0.7);
}
const t0 = performance.now(), F = solveCurrent(bed, M), ms = performance.now() - t0;

const q = [50, 60, 80, 100, 115].map(F.through);
check('the same water passes every section', q.every(v => Math.abs(v - 1) < 0.01), q.map(v => v.toFixed(4)).join(' '));
const v = [0, 0];
const beside = Math.hypot(...currentAt(F, STONE[0] + 1.0, STONE[1], v)), clear = Math.hypot(...currentAt(F, 0.3, 10.5, v));
check('it runs faster squeezing past the stone', beside > clear * 1.15, `${beside.toFixed(2)} vs ${clear.toFixed(2)} m/s`);
check('nothing flows through the stone', Math.hypot(...currentAt(F, STONE[0], STONE[1], v)) < 1e-6);

let out = 0, ashore = 0, bad = 0; const n = 200;
for (let k = 0; k < n; k++) {
  const L = { x: (Math.random() - 0.5) * 2, y: 0.01, z: 3 + Math.random(), vx: 0, vz: 0, yaw: 0, spin: 1, tilt: 0, ph: k, age: 0, afloat: true };
  for (let t = 0; t < 240 && L.z < 12; t += 1 / 60) { stepLeaf(F, L, 1 / 60, t, 0.7); if (!Number.isFinite(L.x + L.z)) bad++; }
  if (!wetAt(F, L.x, L.z)) ashore++; if (L.z >= 12) out++;
}
check('leaves stay on the water', ashore === 0 && bad === 0, `${ashore} ashore`);
check('most leaves find their way downstream', out > n * 0.6, `${out} of ${n} within four minutes`);
check('solving is quick', ms < 1500, `${ms.toFixed(0)} ms for ${N} × ${N}`);
process.exit(failures ? 1 : 0);
