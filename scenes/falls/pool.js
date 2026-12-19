// How the pool drains. The current is solved once over the real stream bed: water enters under the fall,
// leaves downstream, and has to find its way around every stone in between. Leaves ride on the result.
import { POOL } from './terrain.js';

export const N = 128, CELL = POOL.size / N;
const DRY = -0.04;                  // shallower than this the current does not get through

// bed: Float32Array of heights (metres, pool surface = 0) on an M × M grid over the pool's square
export function solveCurrent(bed, M) {
  const depth = new Float32Array(N * N), k = M / N;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const h = bed[Math.floor((i + 0.5) * k) + Math.floor((j + 0.5) * k) * M];
    depth[i + j * N] = h < DRY ? Math.min(-h, 1) : 0;
  }
  // only water connected to the plunge pool takes part
  const wet = new Uint8Array(N * N), stack = [];
  const cellOf = (x, z) => Math.floor((x - POOL.x0) / CELL) + Math.floor((z - POOL.z0) / CELL) * N;
  for (let r = 0; r < 12 && !stack.length; r++) for (let i = -r; i <= r; i++) { const c = cellOf(i * CELL, 2); if (depth[c]) { stack.push(c); break; } }
  while (stack.length) {
    const c = stack.pop(); if (wet[c] || !depth[c]) continue;
    wet[c] = 1; const i = c % N, j = (c / N) | 0;
    if (i) stack.push(c - 1); if (i < N - 1) stack.push(c + 1); if (j) stack.push(c - N); if (j < N - 1) stack.push(c + N);
  }
  const src = new Float32Array(N * N); let total = 0;
  for (let c = 0; c < N * N; c++) if (wet[c]) {
    const x = POOL.x0 + (c % N + 0.5) * CELL, z = POOL.z0 + (((c / N) | 0) + 0.5) * CELL;
    src[c] = Math.exp(-(x * x / 0.8 + (z - 1.7) * (z - 1.7) / 0.5)); if (src[c] < 0.01) src[c] = 0; total += src[c];
  }
  for (let c = 0; c < N * N; c++) src[c] /= total || 1;
  // potential flow weighted by depth: div(depth · grad phi) = -source, phi = 0 at the outlet
  const phi = new Float32Array(N * N), last = N - 2;
  const face = (a, b) => wet[a] && wet[b] ? 2 * depth[a] * depth[b] / (depth[a] + depth[b]) : 0;
  const cells = [];
  for (let j = 1; j < last; j++) for (let i = 1; i < N - 1; i++) {
    const c = i + j * N; if (!wet[c]) continue;
    const l = face(c, c - 1), r = face(c, c + 1), u = face(c, c - N), d = face(c, c + N);
    if (l + r + u + d) cells.push([c, l, r, u, d, 1 / (l + r + u + d)]);
  }
  for (let it = 0; it < 4000; it++) {
    let worst = 0;
    for (const [c, l, r, u, d, s] of cells) {
      const e = (l * phi[c - 1] + r * phi[c + 1] + u * phi[c - N] + d * phi[c + N] + src[c]) * s - phi[c];
      phi[c] += 1.93 * e; if (e > worst) worst = e;
    }
    if (worst < 1e-6) break;
  }
  // discharge (m³/s for an inflow of 1) through faces, then speed at cell centres
  const vel = new Float32Array(N * N * 2);
  const q = (a, b) => face(a, b) * (phi[a] - phi[b]);
  for (let j = 1; j <= last; j++) for (let i = 1; i < N - 1; i++) {
    const c = i + j * N; if (!wet[c]) continue;
    const w = 2 * Math.max(depth[c], 0.12) * CELL;
    vel[c * 2] = (q(c - 1, c) + q(c, c + 1)) / w;
    vel[c * 2 + 1] = (q(c - N, c) + q(c, c + N)) / w;
    const s = Math.hypot(vel[c * 2], vel[c * 2 + 1]), lim = 1.6; if (s > lim) { vel[c * 2] *= lim / s; vel[c * 2 + 1] *= lim / s; }
  }
  const through = j => { let s = 0; for (let i = 1; i < N - 1; i++) s += q(i + j * N, i + (j + 1) * N); return s; };
  return { vel, wet, depth, through };
}

// bilinear current at a point, in m/s for an inflow of 1 m³/s
export function currentAt(F, x, z, out) {
  const u = (x - POOL.x0) / CELL - 0.5, v = (z - POOL.z0) / CELL - 0.5;
  const i = Math.max(0, Math.min(N - 2, Math.floor(u))), j = Math.max(0, Math.min(N - 2, Math.floor(v))), a = u - i, b = v - j, c = (i + j * N) * 2, V = F.vel;
  for (let k = 0; k < 2; k++) out[k] = (V[c + k] * (1 - a) + V[c + 2 + k] * a) * (1 - b) + (V[c + N * 2 + k] * (1 - a) + V[c + N * 2 + 2 + k] * a) * b;
  return out;
}
export const wetAt = (F, x, z) => {
  const i = Math.floor((x - POOL.x0) / CELL), j = Math.floor((z - POOL.z0) / CELL);
  return i >= 0 && j >= 0 && i < N && j < N && F.wet[i + j * N] === 1;
};

// one step of a leaf: falling through air, or afloat and carried by the water
const tmp = [0, 0];
export function stepLeaf(F, L, dt, time, flow) {
  L.age += dt;
  if (!L.afloat) {
    const sw = Math.sin(L.age * 2.6 + L.ph);
    L.x += (0.45 * sw + 0.08) * dt; L.z += 0.25 * Math.cos(L.age * 2.1 + L.ph) * dt;
    L.y -= (0.55 + 0.3 * Math.abs(sw)) * dt; L.yaw += L.spin * dt; L.tilt = 0.8 * sw;
    if (L.y <= 0.012) { L.y = 0.012; L.tilt = 0; L.afloat = true; L.landed = true; if (!wetAt(F, L.x, L.z)) L.dry = true; }
    return;
  }
  if (L.dry) return;
  currentAt(F, L.x, L.z, tmp);
  // slow eddies the steady current leaves out
  const ex = 0.07 * Math.sin(L.z * 2.1 + time * 0.23) + 0.04 * Math.sin(L.z * 4.7 - time * 0.4), ez = 0.07 * Math.sin(L.x * 1.9 - time * 0.19);
  const k = Math.min(1, dt * 2);
  L.vx += (tmp[0] * flow + ex - L.vx) * k; L.vz += (tmp[1] * flow + ez - L.vz) * k;
  const nx = L.x + L.vx * dt, nz = L.z + L.vz * dt;
  if (wetAt(F, nx, L.z)) L.x = nx; else { L.vx *= -0.3; L.spin += (Math.random() - 0.5) * 0.5; }
  if (wetAt(F, L.x, nz)) L.z = nz; else { L.vz *= -0.3; L.spin += (Math.random() - 0.5) * 0.5; }
  L.spin *= 1 - 0.4 * dt; L.yaw += (L.spin * 0.4 + (L.vx - L.vz) * 0.5) * dt;
}
