// A physical model of an espresso shot: the grind, the puck, water forced through it, and what
// dissolves on the way.
//
// The puck is seen from above as a grid of columns across the basket, each a stack of layers. Water
// at the pump's pressure pushes down each column against its resistance (Darcy's law, permeability
// from Kozeny–Carman), so denser or finer columns run slower. Dry coffee soaks water up first, so the
// wetting front advances layer by layer and the quickest columns drip first. Fast flow erodes a
// column and opens it further, which is how a channel grows; fines washed down clog the bottom.
// Solids dissolve from two pools (after Moroney et al., 2015): a fast one on the broken cells at
// particle surfaces and a slow one diffusing out of the particles' insides. The liquid carries what
// it holds down the column and out into the cup.
//
// Units: grams, millimetres, seconds, bar, °C. Water is 1 g/ml.

export const BASKET_D = 58;               // mm
export const NC = 24;                     // columns across the basket
export const NL = 10;                     // layers through the puck
const CELL = BASKET_D / NC;               // mm
const CELL_A = CELL * CELL;               // mm² per column
const RHO_PARTICLE = 1.2;                 // g/cm³: a ground coffee particle, its own pores included
const SOLUBLE = 0.29;                     // fraction of roasted coffee that water can dissolve
const ABSORB = 0.35;                      // g of water the grounds themselves soak up, per g of coffee
const FILL = 0.6;                         // share of the pore space water fills (the rest stays trapped air)
const FINES_D = 35;                       // µm
const CSAT = 0.26;                        // dissolving slows to nothing as the liquid nears this strength
const MU93 = 0.31;
const ERODE = 0.25;                       // how quickly fast flow opens a column further                        // mPa·s, water at 93 °C

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// ---------------- the grinder ----------------
// The dial runs 0 (finest) to 60 (coarsest espresso). Flat burrs give two populations: the coarse
// particles the burr gap sets, and fines (cell-wall fragments) that every grind makes, more of them
// the finer it goes. Finer grinds also clump more from static and oils.
export function grind(setting) {
  const s = clamp(setting, 0, 60);
  const dCoarse = 160 + 6 * s;                         // µm
  const fines = clamp(0.25 - 0.0022 * s, 0.1, 0.3);    // by mass
  const d32 = 1 / (fines / FINES_D + (1 - fines) / dCoarse);   // Sauter mean: what flow "sees"
  const clump = clamp(1.1 - s / 40, 0.15, 1);
  return { setting: s, dCoarse, fines, d32, clump };
}

// ---------------- the bed in the basket ----------------
// How the grounds lie before tamping: mass per column relative to the mean, inside the basket's circle.
export function inBasket(i, j) { const x = (i + 0.5) / NC * 2 - 1, y = (j + 0.5) / NC * 2 - 1; return x * x + y * y < 1; }
export function makeBed(g, seed = 1) {
  const R = rng(seed), m = new Float32Array(NC * NC);
  // clumps: lumps of extra mass beside thin spots, at a few scales
  const amp = 0.05 + 0.22 * g.clump;
  const lumps = [];
  for (let k = 0; k < 26; k++) lumps.push([R() * NC, R() * NC, 1 + R() * 3.5, (R() - 0.5) * 2 * amp]);
  for (let j = 0; j < NC; j++) for (let i = 0; i < NC; i++) {
    if (!inBasket(i, j)) continue;
    let v = 1 + (R() - 0.5) * amp * 0.6;
    for (const [x, y, r, a] of lumps) { const d2 = ((i + 0.5 - x) ** 2 + (j + 0.5 - y) ** 2) / (r * r); if (d2 < 4) v += a * Math.exp(-d2); }
    // grounds falling from the chute pile up in the middle
    const x = (i + 0.5) / NC * 2 - 1, y = (j + 0.5) / NC * 2 - 1;
    v += 0.12 * (1 - (x * x + y * y)) - 0.06;
    m[i + j * NC] = Math.max(0.3, v);
  }
  normalize(m);
  return { m, stirred: new Float32Array(NC * NC) };
}
export function normalize(m) {
  let s = 0, n = 0;
  for (let k = 0; k < m.length; k++) if (inBasket(k % NC, (k / NC) | 0)) { s += m[k]; n++; }
  for (let k = 0; k < m.length; k++) m[k] = inBasket(k % NC, (k / NC) | 0) ? m[k] * n / s : 0;
}
// a pass of the WDT needles at (x, y) in basket units (-1..1): local mass evens toward its neighbours
export function stir(bed, x, y, r = 0.22) {
  const { m } = bed;
  const ci = (x + 1) / 2 * NC - 0.5, cj = (y + 1) / 2 * NC - 0.5, rc = r * NC / 2;
  const out = m.slice();
  for (let j = Math.floor(cj - rc - 1); j <= Math.ceil(cj + rc + 1); j++) for (let i = Math.floor(ci - rc - 1); i <= Math.ceil(ci + rc + 1); i++) {
    if (i < 0 || j < 0 || i >= NC || j >= NC || !inBasket(i, j)) continue;
    const d = Math.hypot(i - ci, j - cj) / rc;
    if (d > 1) continue;
    let s = 0, n = 0;
    for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) { const ii = i + a, jj = j + b; if (ii >= 0 && jj >= 0 && ii < NC && jj < NC && inBasket(ii, jj)) { s += m[ii + jj * NC]; n++; } }
    const w = 0.75 * (1 - d * d);
    out[i + j * NC] = m[i + j * NC] * (1 - w) + (s / n) * w;
    bed.stirred[i + j * NC] = Math.min(1, bed.stirred[i + j * NC] + w);
  }
  m.set(out);
  normalize(m);
}
// how uneven the bed is: the spread of column mass (0 for perfectly even)
export function unevenness(m) {
  let s = 0, s2 = 0, n = 0;
  for (let k = 0; k < m.length; k++) if (inBasket(k % NC, (k / NC) | 0)) { s += m[k]; s2 += m[k] * m[k]; n++; }
  return Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2));
}

// ---------------- the puck and the shot ----------------
// prep: { dose (g), grind (from grind()), bed (from makeBed), tilt: [tx, ty] (mm of rise across the
// basket), tamp (kgf), roastDays, roast (0 light .. 1 dark), screen (puck screen), coldPF (0..1) }
export function createShot(prep) {
  const g = prep.grind, dose = prep.dose;
  const tilt = prep.tilt || [0, 0];
  const nCols = (() => { let n = 0; for (let k = 0; k < NC * NC; k++) if (inBasket(k % NC, (k / NC) | 0)) n++; return n; })();
  const area = nCols * CELL_A;                                                  // mm²
  // a light tamp leaves the bed loose and full of air; anything past ~10 kgf barely matters,
  // because 9 bar of water presses on the puck with more than 200 kgf
  const tampK = clamp(prep.tamp ?? 14, 0, 30);
  const bulk = 0.36 + 0.13 * (1 - Math.exp(-tampK / 6));                       // g/cm³ after tamping
  const H = dose / bulk / area * 1000;                                           // mm, mean puck height
  // the solubles: a fast pool on cut surfaces (fines are nearly all surface), the rest slow
  const delta = 45;                                                              // µm of broken cells at a particle's surface
  const surf = g.fines + (1 - g.fines) * (1 - Math.pow(1 - 2 * delta / g.dCoarse, 3));
  const kSlow = 0.012 * (340 / g.dCoarse) ** 2;                                 // 1/s at 93 °C
  const kFast = 0.42;
  // permeability scale: Kozeny–Carman's d² ε³ / 180 (1-ε)², times a calibration that stands in for
  // the puck's real fine structure (fines lodged between coarse particles, swelling as they wet)
  const KC = 0.00039;
  const R = rng(prep.seed || 7);

  const N = NC * NC;
  const col = [];
  for (let k = 0; k < N; k++) {
    const i = k % NC, j = (k / NC) | 0;
    if (!inBasket(i, j)) { col.push(null); continue; }
    const x = (i + 0.5) / NC * 2 - 1, y = (j + 0.5) / NC * 2 - 1, r = Math.hypot(x, y);
    const mass = dose * prep.bed.m[k] / nCols;
    // a tilted tamp: the puck is thinner on one side, so packed tighter there
    const h = Math.max(H * 0.5, H + (tilt[0] * x + tilt[1] * y) / 2);
    let rho = mass / (h * CELL_A) * 1000;                                       // g/cm³
    // coffee packs looser against the basket wall
    if (r > 0.86) rho *= 0.985;
    const eps = clamp(1 - rho / RHO_PARTICLE, 0.2, 0.85);
    const layers = [];
    for (let l = 0; l < NL; l++) {
      const lm = mass / NL;
      layers.push({
        m: lm,
        k: KC * (g.d32 / 100) ** 2 * eps ** 3 / (1 - eps) ** 2 * (0.9 + 0.2 * R()),
        fast: lm * SOLUBLE * surf, slow: lm * SOLUBLE * (1 - surf),
        water: 0, cap: lm * ABSORB + FILL * eps * (h / NL) * CELL_A / 1000,   // g of water to wet it
        pore: FILL * eps * (h / NL) * CELL_A / 1000,                          // g of liquid that moves through
        sol: 0, fines: 0,
      });
    }
    col.push({ i, j, x, y, h, mass, layers, wet: 0, q: 0, out: 0, solidsOut: 0, extracted: 0, erosion: 1, crack: 1 });
  }

  // each column's own conductance when fully wet, relative to the mean: where a channel would start
  {
    const cs = col.filter(Boolean);
    for (const c of cs) { let r = 0; for (const L of c.layers) r += (c.h / NL) / L.k; c.g0 = 1 / r; }
    const mg = cs.reduce((a, c) => a + c.g0, 0) / cs.length;
    for (const c of cs) c.rel0 = c.g0 / mg;
  }
  const S = {
    t: 0, prep, dose, H, area, cols: col.filter(Boolean),
    pressure: 0, flow: 0, cupWater: 0, cupSolids: 0, waterIn: 0, headspace: 0,
    headCap: Math.max(1, (prep.screen ? 0.6 : 1.0) * (19.5 - H) * area / 1000 * 0.5),  // g of water above the puck before it presses
    firstDrip: null, crema: 0, wetFrac: 0, meanQ: 0, soaked: 0, chW: 0, chSum: 0, lastConc: 0, history: [], channel: 0, dPdt: 0, lastP: 0, wetAll: false,
  };
  S.solubleStart = S.cols.reduce((a, c) => a + c.layers.reduce((b, l) => b + l.fast + l.slow, 0), 0);
  // the CO₂ still in the beans, which foams as crema when the brew leaves the puck
  S.co2 = Math.exp(-(prep.roastDays ?? 10) / 14) * (0.6 + 0.6 * (prep.roast ?? 0.5));

  // ---- one step; set: the paddle's pressure (bar) ----
  S.step = (dt, set) => {
    S.t += dt;
    // brew water: 93 °C at the boiler, cooled at first by a cold portafilter
    const T = 93 - 4 * (prep.coldPF ?? 0) * Math.exp(-S.t / 6);
    const tf = Math.exp(0.035 * (T - 93));
    const mu = MU93 * Math.exp(-0.022 * (T - 93));
    // the puck's total conductance now: each column is its wetted layers in series
    let G = 0;
    for (const c of S.cols) {
      let r = 0;
      const n = Math.min(NL, Math.max(1, Math.ceil(c.wet)));
      for (let l = 0; l < n; l++) { const L = c.layers[l]; r += (c.h / NL) / (L.k * c.erosion * c.crack * (L.fines > 0 ? 1 / (1 + L.fines * 8) : 1)); }
      c.G = CELL_A / (mu * r);            // ml/s per bar
      G += c.G;
    }
    // pressure: what the paddle asks for, limited by what the pump can push at this flow. Until the
    // headspace above the puck is full, water just pours onto it.
    const pumpMax = 12, pumpFree = 7;     // bar at no flow, ml/s at no pressure
    const comp = p => 1 / (1 + p / 5);    // the puck compacts under pressure
    let P;
    if (S.headspace < S.headCap) P = Math.min(set, 0.4);
    else {
      P = set;
      // flow = G·P·comp(P); the pump curve: P = pumpMax (1 - flow / pumpFree)
      for (let it = 0; it < 6; it++) { const Q = G * P * comp(P); const Pp = pumpMax * (1 - Q / pumpFree); P = Math.min(set, Math.max(0, (P + Pp) / 2)); }
    }
    S.dPdt = (P - S.lastP) / dt; S.lastP = P;
    S.pressure = P;
    // a sharp rise in pressure on a freshly wet, uneven puck cracks its weakest spots open
    // and full pressure on a puck that is not yet wet through drives water down its loosest paths
    // ahead of the rest. Both crack those columns open; a gentle pre-infusion avoids both.
    const shock = Math.max(0, S.dPdt - 4) * dt * 0.03 + (S.soaked < 0.6 && P > 4 ? (P - 4) * dt * 0.03 : 0);
    if (shock > 0) for (const c of S.cols) if (c.rel0 > 1.2) c.crack = Math.min(4, c.crack * (1 + shock * (c.rel0 - 1.2) * 8));
    let Qin = 0;
    S.meanG = G / S.cols.length;
    S.meanQ = S.meanG * P * comp(P);
    if (S.headspace < S.headCap) {
      const fill = pumpFree * (1 - 0.4 / pumpMax) * dt * (set > 0.05 ? 1 : 0);
      S.headspace += fill; S.waterIn += fill;
    }
    let wetCols = 0, outW = 0, outS = 0;
    for (const c of S.cols) {
      // flow through this column, in g/s
      const q = P > 0 ? c.G * P * comp(P) : 0;
      c.q = q;
      let vin = q * dt;
      Qin += vin;
      // the wetting front: dry layers take up water before any passes on
      while (vin > 0 && c.wet < NL) {
        const L = c.layers[Math.floor(c.wet)];
        const need = L.cap - L.water;
        const take = Math.min(need, vin);
        L.water += take; vin -= take;
        if (L.water >= L.cap - 1e-9) c.wet = Math.floor(c.wet) + 1; else c.wet = Math.floor(c.wet) + L.water / L.cap;
      }
      if (c.wet >= NL) wetCols++;
      // dissolving, in every layer the water has reached
      for (let l = 0; l < Math.min(NL, Math.ceil(c.wet)); l++) {
        const L = c.layers[l];
        if (L.water <= 0) continue;
        const conc = L.sol / (L.pore + L.sol);
        const drive = Math.max(0, 1 - conc / CSAT) * Math.min(1, L.water / L.cap);
        const df = L.fast * (1 - Math.exp(-kFast * tf * drive * dt));
        const ds = L.slow * (1 - Math.exp(-kSlow * tf * tf * drive * dt));
        L.fast -= df; L.slow -= ds; L.sol += df + ds; c.extracted += df + ds;
      }
      // the liquid moves down: each layer passes on the share of its pore liquid displaced this step
      if (vin > 0 && c.wet >= NL) {
        let carry = 0;           // solids coming in from above
        const sub = Math.min(200, Math.max(1, Math.ceil(vin / (c.layers[0].pore * 0.5))));
        const v = vin / sub;
        for (let s = 0; s < sub; s++) {
          carry = 0;
          for (let l = 0; l < NL; l++) {
            const L = c.layers[l];
            const f = Math.min(1, v / L.pore);
            const leave = L.sol * f;
            L.sol += carry - leave;
            carry = leave;
          }
          outW += v; outS += carry;
          c.out += v + carry; c.solidsOut += carry;
        }
        // fast flow erodes the column, opening it further; fines wash down to the bottom layer
        // erosion grows with how much faster this column runs than the puck as a whole
        const vel = q / CELL_A * 1000;                    // mm/s through the column
        const rel = q / Math.max(1e-9, S.meanQ);
        if (rel > 1.3 && c.erosion < 5) {
          const grow = (rel - 1.3) * dt * ERODE * Math.min(1, P / 6);
          c.erosion = Math.min(5, c.erosion * (1 + grow));
          // a channel's walls are scoured: water strips particles it would otherwise only seep past
          for (const L of c.layers) { const mv = L.slow * Math.min(1, grow * 8); L.slow -= mv; L.fast += mv; }
        }
        const moved = Math.min(0.02, vel * dt * 0.0016) * g.fines;
        c.layers[NL - 1].fines += moved;
      }
    }
    S.wetFrac = wetCols / S.cols.length;
    S.soaked = S.cols.reduce((a, c) => a + c.wet, 0) / (S.cols.length * NL);   // how far the water has got, on average
    if (!S.wetAll && S.wetFrac > 0.98) S.wetAll = true;
    S.waterIn += Qin;
    S.flow = (outW + outS) / dt;
    S.cupWater += outW; S.cupSolids += outS;
    if (outW > 0 && S.firstDrip === null) S.firstDrip = S.t;
    S.lastConc = outW > 0 ? outS / (outW + outS) : 0;
    // crema: CO₂ coming out of solution as the brew drops from pump pressure to the air
    S.crema += (outW + outS) * S.co2 * clamp(P / 9, 0, 1.2) * 0.1;
    // the share of the flow going through columns running much faster than the rest
    let fast = 0, all = 0;
    const meanQ = S.cols.reduce((a, c) => a + c.q, 0) / S.cols.length;
    for (const c of S.cols) { all += c.q; if (c.q > meanQ * 1.5) fast += c.q - meanQ; }
    S.channel = all > 0 ? fast / all : 0;
    // averaged over the shot, weighted by what reached the cup
    if (S.wetAll) { S.chSum += S.channel * (outW + outS); S.chW += outW + outS; }
    if (S.history.length === 0 || S.t - S.history[S.history.length - 1].t >= 0.25) S.history.push({ t: S.t, p: P, flow: S.flow, cup: S.cup, conc: S.lastConc });
  };

  Object.defineProperty(S, 'cup', { get: () => S.cupWater + S.cupSolids });
  S.ey = () => S.cupSolids / S.dose;
  S.tds = () => S.cupSolids / Math.max(1e-6, S.cup);

  // where everything went (for tests): water in = water in the cup + held in the puck + above it
  S.ledger = () => {
    let held = 0, sol = 0, left = 0;
    for (const c of S.cols) for (const L of c.layers) { held += L.water; sol += L.sol; left += L.fast + L.slow; }
    return { waterIn: S.waterIn, cupWater: S.cupWater, held, headspace: S.headspace, solubleStart: S.solubleStart, cupSolids: S.cupSolids, dissolvedInPuck: sol, undissolved: left };
  };

  // ---- the tasting card ----
  S.taste = () => {
    const ey = S.ey() * 100, tds = S.tds() * 100, ratio = S.cup / S.dose, time = S.t;
    // each column's own extraction. Sourness: how much of the coffee was under-extracted, leaving its
    // sugars behind. Bitterness: how much of what is in the cup came from over-extracted coffee.
    let sour = 0, bitter = 0, wm = 0, ws = 0;
    for (const c of S.cols) {
      const e = c.solidsOut / c.mass * 100;
      wm += c.mass; ws += c.solidsOut;
      if (e < 17.5) sour += c.mass * Math.min(1, (17.5 - e) / 4);
      if (e > 23.5) bitter += c.solidsOut * Math.min(1, (e - 23.5) / 3);
    }
    sour = wm ? sour / wm : 0;
    bitter = ws ? Math.min(1, 2.2 * bitter / ws) : 0;   // bitterness is tasted at low levels
    // and the cup as a whole
    if (ey < 19.5) sour = Math.max(sour, Math.min(1, (19.5 - ey) / 2.5));
    if (ey > 22.5) bitter = Math.max(bitter, Math.min(1, (ey - 22.5) / 2.5));
    const channelled = S.channelAvg > 0.12 || (sour > 0.2 && bitter > 0.2);
    const words = [];
    if (sour > 0.45) words.push('sour'); else if (sour > 0.2) words.push('bright');
    if (bitter > 0.45) words.push('bitter', 'astringent'); else if (bitter > 0.2) words.push('a little bitter');
    if (sour < 0.2 && bitter < 0.2) words.push('sweet', 'balanced');
    if (tds < 7) words.push('thin'); else if (tds > 13) words.push('intense'); else if (tds > 8) words.push('syrupy');
    if (S.crema > 3 && S.co2 > 0.35) words.push('thick crema');
    let hint;
    if (channelled && sour > 0.15 && bitter > 0.15) hint = 'Sour and bitter at once: water found a channel. Stir the grounds more and tamp level; leave the grind.';
    else if (sour > 0.35) hint = 'A touch sour: try a little finer.';
    else if (bitter > 0.35) hint = 'A touch bitter: try a little coarser.';
    else if (tds < 7) hint = 'Thin: stop the shot a little sooner, or use a little more coffee.';
    else if (tds > 13.5) hint = 'Very strong: let it run a little longer.';
    else hint = 'Lovely. Keep this recipe.';
    return { ey, tds, ratio, time, firstDrip: S.firstDrip, sour, bitter, words, hint, channel: S.channelAvg };
  };
  // the share of the shot that ran through channels
  Object.defineProperty(S, 'channelAvg', { get: () => S.chW > 0 ? S.chSum / S.chW : 0 });
  return S;
}

// a typical profile for the paddle: pre-infuse at 2 bar until the puck is wet through, ramp to 9 over `ramp` seconds
export function profile(t, pre = 8, ramp = 3, peak = 9) {
  if (t < pre) return 2;
  return Math.min(peak, 2 + (peak - 2) * (t - pre) / ramp);
}
