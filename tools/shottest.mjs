// Headless checks of the espresso model: node tools/shottest.mjs [--verbose]
import { grind, makeBed, stir, createShot, profile, unevenness, NC } from '../scenes/espresso/shot.js';

const verbose = process.argv.includes('--verbose');
let failures = 0;
const check = (name, ok, detail) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); if (!ok) failures++; };
const f1 = v => v.toFixed(1);

// a well-prepared bed: stirred all over in circles, like a careful barista with a WDT tool
function prepared(g, seed = 1, passes = 6) {
  const bed = makeBed(g, seed);
  for (let p = 0; p < passes; p++) for (let a = 0; a < 60; a++) {
    const r = 0.85 * (a % 20) / 19, t = a * 2.4 + p;
    stir(bed, Math.cos(t) * r, Math.sin(t) * r);
  }
  return bed;
}
// pull a shot to a target weight with a paddle profile; returns the shot
function pull({ setting = 30, dose = 18, target = 36, bed, tilt = [0, 0], pre = 8, ramp = 3, roastDays = 10, seed = 1, tamp = 14 }) {
  const g = grind(setting);
  const S = createShot({ dose, grind: g, bed: bed || prepared(g, seed), tilt, tamp, roastDays, roast: 0.5, seed });
  const dt = 1 / 60;
  while (S.cup < target && S.t < 90) S.step(dt, profile(S.t, pre, ramp));
  if (verbose) {
    const T = S.taste();
    console.log(`      grind ${setting} tilt ${tilt} pre ${pre}s ramp ${ramp}s: ${f1(S.cup)} g in ${f1(S.t)} s (first drip ${f1(S.firstDrip ?? 0)} s), ` +
      `EY ${f1(T.ey)}%, TDS ${f1(T.tds)}%, channel ${(T.channel * 100).toFixed(0)}%, peak ${f1(Math.max(...S.history.map(h => h.p)))} bar, flow ${f1(S.history.at(-1).flow)} g/s — ${T.words.join(', ')}`);
  }
  return S;
}

// 1. the textbook shot
{
  const S = pull({});
  const T = S.taste();
  check('a good recipe runs 25–30 s', S.t >= 24 && S.t <= 31, `${f1(S.t)} s for ${f1(S.cup)} g, first drips at ${f1(S.firstDrip)} s`);
  check('and extracts 19–22%', T.ey >= 19 && T.ey <= 22.5, `EY ${f1(T.ey)}%, TDS ${f1(T.tds)}%`);
  check('and tastes balanced', T.sour < 0.25 && T.bitter < 0.25, `${T.words.join(', ')}; "${T.hint}"`);
}

// 2. grind: coarser is faster, weaker and sour; finer is slower, stronger and bitter
{
  const c = pull({ setting: 44 }), m = pull({ setting: 30 }), f = pull({ setting: 18 });
  const tc = c.taste(), tm = m.taste(), tf = f.taste();
  check('coarser runs faster and extracts less', c.t < m.t - 5 && tc.ey < tm.ey - 1.5, `${f1(c.t)} s, EY ${f1(tc.ey)}% vs ${f1(m.t)} s, EY ${f1(tm.ey)}%`);
  check('finer runs slower and extracts more', f.t > m.t + 5 && tf.ey > tm.ey + 1.5, `${f1(f.t)} s, EY ${f1(tf.ey)}%`);
  check('coarse tastes sour, fine tastes bitter', tc.sour > 0.3 && tf.bitter > 0.3, `coarse: ${tc.words.join(', ')} · fine: ${tf.words.join(', ')}`);
}

// 3. a badly prepared puck channels and tastes sour and bitter together
{
  const g = grind(30);
  const lumpy = makeBed(g, 3);
  const good = pull({ bed: prepared(g, 3), seed: 3 }), bad = pull({ bed: lumpy, seed: 3 }), tilted = pull({ tilt: [2.2, 0.8], seed: 3 });
  const tg = good.taste(), tb = bad.taste(), tt = tilted.taste();
  check('stirring evens the bed', unevenness(prepared(g, 3).m) < unevenness(lumpy.m) * 0.5, `spread ${unevenness(lumpy.m).toFixed(3)} → ${unevenness(prepared(g, 3).m).toFixed(3)}`);
  check('an unstirred puck channels', tb.channel > tg.channel * 1.5 && tb.channel > 0.12, `${(tb.channel * 100).toFixed(0)}% of flow in fast paths vs ${(tg.channel * 100).toFixed(0)}%`);
  check('…and tastes sour and bitter at once', tb.sour > 0.15 && tb.bitter > 0.15, `${tb.words.join(', ')}; "${tb.hint}"`);
  check('a tilted tamp channels too', tt.channel > tg.channel * 1.5, `${(tt.channel * 100).toFixed(0)}%, ${tt.words.join(', ')}`);
}

// 4. pre-infusion and a gentle ramp reduce channelling
{
  const g = grind(30);
  const bed = () => { const b = makeBed(g, 5); for (let a = 0; a < 80; a++) stir(b, Math.cos(a) * 0.6, Math.sin(a) * 0.6); return b; };
  const gentle = pull({ bed: bed(), pre: 9, ramp: 4, seed: 5 }), harsh = pull({ bed: bed(), pre: 0.01, ramp: 0.3, seed: 5 });
  check('pre-infusion and a gentle ramp channel less', gentle.taste().channel < harsh.taste().channel * 0.8,
    `${(gentle.taste().channel * 100).toFixed(0)}% vs ${(harsh.taste().channel * 100).toFixed(0)}% straight to 9 bar`);
}

// 5. nothing is lost: water and coffee solids are all accounted for
{
  const S = pull({});
  const L = S.ledger();
  const water = L.waterIn - (L.cupWater + L.held + L.headspace);
  const solids = L.solubleStart - (L.cupSolids + L.dissolvedInPuck + L.undissolved);
  check('water in = cup + puck + above the puck', Math.abs(water) < 1e-6 * L.waterIn, `in ${f1(L.waterIn)} g: cup ${f1(L.cupWater)}, puck ${f1(L.held)}, above ${f1(L.headspace)} (off by ${water.toExponential(1)})`);
  check('solubles are conserved', Math.abs(solids) < 1e-9 * L.solubleStart, `off by ${solids.toExponential(1)} g`);
}

// 6. fresh beans foam, old ones don't
{
  const fresh = pull({ roastDays: 7 }), stale = pull({ roastDays: 60 });
  check('fresh beans make more crema', fresh.crema > stale.crema * 3, `crema ${f1(fresh.crema)} vs ${f1(stale.crema)}`);
}

// 7. speed
{
  const g = grind(30), S = createShot({ dose: 18, grind: g, bed: prepared(g), roastDays: 10 });
  const t0 = performance.now(); let n = 0;
  while (S.t < 30) { S.step(1 / 60, profile(S.t)); n++; }
  const ms = (performance.now() - t0) / n;
  check('a step costs under 1 ms', ms < 1, ms.toFixed(3) + ' ms');
}
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
