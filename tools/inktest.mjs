// Headless checks for the ink model (scenes/ink/paper.js, brush.js).
// Run: node tools/inktest.mjs [--verbose]
import { createPaper, SIM_DT, EPS } from '../scenes/ink/paper.js';
import { createBrush } from '../scenes/ink/brush.js';

const VERBOSE = process.argv.includes('--verbose');
let failed = 0;
const check = (name, ok, detail) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  — ${detail}`); if (!ok) failed++; };
const f2 = v => v.toFixed(2), f1 = v => v.toFixed(1);

// a dab: a soft disc of liquid laid at once, as a brush touched straight down would
function dab(p, cx, cy, r, water, carbon) {
  // spread over several overlapping stamps so the disc is even
  const n = 24;
  for (let k = 0; k < n; k++) {
    const a = k * 2.39996, rr = Math.sqrt((k + 0.5) / n) * r * 0.7;
    p.stamp(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, r * 0.45, water / n, carbon / n, 1);
  }
}
// area-equivalent radius (cells) of where carbon is above a share of its peak
function inkRadius(p, share = 0.06) {
  let peak = 0; for (let o = 0; o < p.W * p.H; o++) peak = Math.max(peak, p.ink(o));
  let n = 0; for (let o = 0; o < p.W * p.H; o++) if (p.ink(o) > peak * share) n++;
  return Math.sqrt(n / Math.PI);
}
function wetRadius(p) { let n = 0; for (let o = 0; o < p.W * p.H; o++) if (p.wet(o)) n++; return Math.sqrt(n / Math.PI); }
const dry = p => { let n = 0; for (let o = 0; o < p.W * p.H; o++) if (p.wet(o)) n++; return n === 0; };
function runUntilDry(p, max = 400) { while (!dry(p) && p.t < max) p.run(1); return p.t; }

// ---- a dab spreads, and how far depends on the paper, the ink and what is already wet ----
const R0 = 10;                          // a 1 cm dab
function spread(kind, carbonShare = 0.6, prewet = false, seconds = 4) {
  const p = createPaper(160, 160, { kind, seed: 11 });
  if (prewet) { dab(p, 80, 80, 34, 34 * 34 * 3.0, 0); p.run(0.5); }
  dab(p, 80, 80, R0, R0 * R0 * 3.2, R0 * R0 * 3.2 * carbonShare);
  p.run(seconds);
  return { p, ink: inkRadius(p), wet: wetRadius(p) };
}
const half = spread('half'), raw = spread('raw'), sized = spread('sized');
if (VERBOSE) console.log(`  dab radius ${R0} → raw ink ${f1(raw.ink)} wet ${f1(raw.wet)} · half ${f1(half.ink)} / ${f1(half.wet)} · sized ${f1(sized.ink)} / ${f1(sized.wet)}`);
check('raw paper bleeds farther than sized', raw.ink > sized.ink * 1.3 && raw.ink > half.ink && half.ink > sized.ink,
  `ink radius after 4 s: raw ${f1(raw.ink * 0.5)} mm, half ${f1(half.ink * 0.5)} mm, sized ${f1(sized.ink * 0.5)} mm`);
check('on raw paper water runs ahead of the carbon (a pale halo)', raw.wet > raw.ink * 1.1,
  `wet / inked radius ${f2(raw.wet / raw.ink)} (half-sized ${f2(half.wet / half.ink)}, sized ${f2(sized.wet / sized.ink)})`);

const wetOnWet = spread('half', 0.6, true);
check('ink on wet paper spreads far more than on dry', wetOnWet.ink > half.ink * 1.6,
  `${f1(wetOnWet.ink * 0.5)} mm vs ${f1(half.ink * 0.5)} mm (× ${f2(wetOnWet.ink / half.ink)})`);

const thin = spread('raw', 0.12), thick = spread('raw', 1.2);
check('on raw paper thin ink bleeds farther than thick', thin.ink > thick.ink * 1.08,
  `thin ${f1(thin.ink * 0.5)} mm, thick ${f1(thick.ink * 0.5)} mm`);

// ---- drying: a pool on sized paper dries with a dark rim (the coffee-ring effect), and what has
// dried stays put ----
{
  const p = createPaper(160, 160, { kind: 'sized', seed: 5 });
  dab(p, 80, 80, R0, R0 * R0 * 3.2, R0 * R0 * 3.2 * 0.4);
  const t = runUntilDry(p);
  const rI = inkRadius(p, 0.06);
  let inner = 0, ni = 0, outer = 0, no = 0;
  for (let j = 0; j < 160; j++) for (let i = 0; i < 160; i++) {
    const d = Math.hypot(i + 0.5 - 80, j + 0.5 - 80) / rI, v = p.ink(i + j * 160);
    if (d < 0.45) { inner += v; ni++; } else if (d > 0.75 && d < 0.97) { outer += v; no++; }
  }
  inner /= ni; outer /= no;
  check('a dab drying on sized paper darkens at its edge', outer > inner * 1.12, `edge ${f2(outer)} vs centre ${f2(inner)} (× ${f2(outer / inner)}); dry in ${t.toFixed(0)} s`);
  check('a heavy dab dries in a minute or two', t > 40 && t < 150, `${t.toFixed(0)} s`);

  const before = Float32Array.from({ length: 160 * 160 }, (_, o) => p.ink(o));
  dab(p, 80, 80, R0 * 1.4, R0 * R0 * 6, 0);
  p.run(6);
  let moved = 0, total = 0;
  for (let o = 0; o < 160 * 160; o++) { moved += Math.abs(p.ink(o) - before[o]); total += before[o]; }
  check('re-wetting dried ink does not move it', moved < total * 1e-4, `moved ${(moved / total * 100).toExponential(1)}% of the carbon`);
}

// ---- conservation over a brush stroke and drying ----
{
  const p = createPaper(200, 160, { kind: 'raw', seed: 9 });
  const b = createBrush('mixed');
  b.dip({ water: 1e9, carbon: 1e9 * 0.5 }, 1);
  for (let k = 0; k <= 60; k++) b.move(30 + k * 2.4, 80 + Math.sin(k / 9) * 18, 0.6, 1 / 60, p), p.step(), p.step(), p.step(), p.step();
  b.lift();
  p.run(20);
  const T = p.totals(), L = p.L;
  const water = T.water + L.evaporated + L.felt;
  check('water is conserved', Math.abs(water - L.waterIn) < L.waterIn * 1e-4,
    `in ${f1(L.waterIn)}: on paper ${f1(T.water)}, evaporated ${f1(L.evaporated)}, into the felt ${f1(L.felt)} (off by ${((water - L.waterIn) / L.waterIn * 100).toExponential(1)}%)`);
  check('carbon is conserved', Math.abs(T.ink - L.inkIn) < L.inkIn * 1e-4,
    `in ${f1(L.inkIn)}, on paper ${f1(T.ink)} (off by ${((T.ink - L.inkIn) / L.inkIn * 100).toExponential(1)}%)`);
}

// ---- the brush: a dry brush breaks up, a tip-loaded brush paints a gradient ----
function stroke(brush, kind = 'half', { y = 80, len = 140, p = 0.55, speed = 160 } = {}) {
  const P = createPaper(200, 160, { kind, seed: 4 });
  const steps = Math.ceil(len / speed * 60);
  for (let k = 0; k <= steps; k++) { brush.move(30 + len * k / steps, y, p, 1 / 60, P); P.step(); P.step(); P.step(); P.step(); }
  brush.lift();
  return P;
}
// share of the stroke's band that has carbon, judged against a wet stroke's band
function coverage(P, band) {
  let n = 0, inked = 0;
  for (const o of band) { n++; if (P.ink(o) > 0.02) inked++; }
  return inked / n;
}
{
  const wetB = createBrush('mixed'); wetB.dip({ water: 1e9, carbon: 0.5e9 });
  const Pw = stroke(wetB, 'sized');
  const band = [];
  for (let j = 0; j < 160; j++) for (let i = 60; i < 150; i++) if (Pw.ink(i + j * 200) > 0.02) band.push(i + j * 200);
  const dryB = createBrush('mixed'); dryB.dip({ water: 1e9, carbon: 0.5e9 }); dryB.blot(0.07);
  const Pd = stroke(dryB, 'sized');
  const cw = coverage(Pw, band), cd = coverage(Pd, band);
  check('a nearly dry brush leaves white gaps', cd < 0.7 && cw > 0.95, `dry brush covers ${(cd * 100).toFixed(0)}% of the stroke, a loaded one ${(cw * 100).toFixed(0)}%`);
}
{
  const b = createBrush('goat');
  b.dip({ water: 1e9, carbon: 0 }, 1);       // water through the whole tuft
  b.blot(0.7);
  b.dip({ water: 1e9, carbon: 1.1e9 }, 0.35); // just the tip in thick ink
  b.slant = Math.PI / 2;                     // side brush: hairs lie across the stroke
  const P = stroke(b, 'sized', { p: 0.7, len: 110, speed: 120 });
  // across the stroke at its middle: the tip side against the belly side
  const i = 85, col = [];
  for (let j = 0; j < 160; j++) col.push(P.ink(i + j * 200));
  const inked = col.map((v, j) => [v, j]).filter(([v]) => v > 0.02);
  const third = Math.max(1, Math.floor(inked.length / 3));
  const avg = a => a.reduce((s, [v]) => s + v, 0) / a.length;
  const a = avg(inked.slice(0, third)), z = avg(inked.slice(-third));
  const ratio = Math.max(a, z) / Math.max(1e-6, Math.min(a, z));
  check('a tip-loaded brush laid sideways paints a gradient', ratio > 2, `one edge ${f2(Math.max(a, z))}, the other ${f2(Math.min(a, z))} (× ${f2(ratio)}) across ${(inked.length * 0.5).toFixed(0)} mm`);
}

// ---- speed ----
{
  const p = createPaper(256, 256, { kind: 'raw', seed: 2 });
  for (let k = 0; k < 6; k++) dab(p, 40 + k * 35, 128, 14, 600, 200);
  const t0 = performance.now(); for (let k = 0; k < 120; k++) p.step();
  const ms = (performance.now() - t0) / 120;
  check('the CPU reference steps a 256² sheet quickly enough to test', ms < 15, `${ms.toFixed(2)} ms a step`);
}

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
