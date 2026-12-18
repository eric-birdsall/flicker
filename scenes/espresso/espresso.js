// Espresso: a quiet kitchen counter in the morning, a machine, a grinder and the tools to pull one
// good shot. Every step is done by hand; the shot itself is the model in shot.js.
import { grind as grindOf, makeBed, stir, createShot, unevenness, NC, inBasket } from './shot.js';
import { createRenderer } from './render.js';
import { M4, Builder } from '../../core/mesh.js';

const CSS = `
  .e-bar { left: 50%; bottom: 16px; transform: translateX(-50%); display: flex; align-items: center; gap: 6px; padding: 5px; border-radius: 999px;
           background: rgb(30 24 18 / .45); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); z-index: 3; }
  .e-bar button { border: 0; background: none; color: #f6eee2; font: 13px system-ui, -apple-system, sans-serif; padding: 9px 13px; border-radius: 999px; cursor: pointer; text-shadow: 0 1px 3px #000; }
  .e-bar button[aria-pressed="true"] { background: rgb(255 248 236 / .18); }
  .e-bar button:disabled { opacity: .35; cursor: default; }
  .e-bar .sep { width: 1px; height: 22px; background: rgb(255 255 255 / .18); margin: 0 2px; }
  .e-bar button.go { background: rgb(255 240 220 / .2); font-weight: 600; }
  #e-steps { left: 50%; top: 16px; transform: translateX(-50%); display: flex; gap: 14px; font-size: 12px; letter-spacing: .06em; text-transform: uppercase; z-index: 3; opacity: .85; }
  #e-steps span { opacity: .45; } #e-steps span.on { opacity: 1; } #e-steps span.done { opacity: .7; }
  #e-hint { inset: auto 0 84px; text-align: center; font-size: 16px; pointer-events: none; transition: opacity .8s; z-index: 2; }
  #e-card { left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(340px, 86vw); padding: 22px 22px 16px; border-radius: 18px;
            background: rgb(250 244 234 / .94); color: #2b2118; text-shadow: none; z-index: 4; box-shadow: 0 20px 60px rgb(0 0 0 / .35); font-size: 14px; }
  #e-card[hidden] { display: none; }
  #e-card h2 { margin: 0 0 2px; font: 600 20px/1.2 ui-serif, Georgia, serif; }
  #e-card .words { font: italic 17px/1.35 ui-serif, Georgia, serif; margin: 6px 0 12px; color: #5a3c22; }
  #e-card dl { display: grid; grid-template-columns: auto 1fr; gap: 3px 14px; margin: 0 0 12px; }
  #e-card dt { color: #8a7562; } #e-card dd { margin: 0; font-variant-numeric: tabular-nums; }
  #e-card .hint { padding: 10px 12px; border-radius: 10px; background: rgb(120 80 40 / .09); margin-bottom: 14px; }
  #e-card button { border: 0; border-radius: 999px; padding: 10px 16px; font: 600 14px system-ui, sans-serif; background: #3b2a1c; color: #f6eee2; cursor: pointer; }
  #e-card .row { display: flex; gap: 8px; justify-content: flex-end; }
  #e-card button.light { background: rgb(60 40 20 / .1); color: #3b2a1c; }
  #e-set { right: 16px; top: 14px; width: 40px; height: 40px; display: grid; place-items: center; opacity: .85; z-index: 3; }
  #e-panel { right: 16px; top: 62px; width: 240px; padding: 14px; border-radius: 16px; background: rgb(30 24 18 / .75);
             backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); z-index: 3; display: grid; gap: 10px; font-size: 13px; }
  #e-panel[hidden] { display: none; }
  #e-panel label { display: flex; gap: 8px; align-items: center; cursor: pointer; }
  body.e-grab #gl { cursor: grab; }
  @media (max-width: 520px) { #e-steps { display: none; } .e-bar button { padding: 8px 9px; font-size: 12px; } }
`;
const HTML = `
  <div id="e-steps" class="ui"><span data-s="beans">Beans</span><span data-s="grind">Grind</span><span data-s="prep">Prep</span><span data-s="pull">Pull</span><span data-s="taste">Taste</span></div>
  <div id="e-hint" class="ui"></div>
  <div class="ui e-bar" id="e-bar"></div>
  <button id="e-set" class="ui btn" aria-label="Espresso settings" aria-expanded="false">
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>
  </button>
  <div id="e-panel" class="ui" hidden>
    <label><input type="checkbox" id="e-auto"> Barista does the prep</label>
    <label><input type="checkbox" id="e-density"> Show how evenly the grounds lie</label>
  </div>
  <div id="e-card" class="ui" role="dialog" aria-label="Tasting notes" hidden></div>
`;

// three jars of beans: roast level and days since roasting
const JARS = [
  { name: 'Washed Ethiopia', note: 'light roast · 9 days', roast: 0.2, days: 9, col: [0.36, 0.2, 0.1] },
  { name: 'Huila, Colombia', note: 'medium roast · 12 days', roast: 0.5, days: 12, col: [0.24, 0.12, 0.06] },
  { name: 'Old house blend', note: 'dark roast · 7 weeks', roast: 0.85, days: 49, col: [0.11, 0.06, 0.035] },
];
const BEAN_G = 0.135;
const KEY = 'flicker.espresso.v1';

// where things stand on the counter (metres; the counter top is y = 0, +z toward you)
const GROUP = [0.32, 0.215, -0.02];          // centre of the group head's underside
const BASKET_R = 0.029, BASKET_H = 0.022;
const PF_MAT = [-0.06, 0.012, 0.12];         // the portafilter's basket, resting on the tamping mat
const GRINDER = [-0.42, 0, -0.26];
const DOSE_CUP = [-0.42, 0.016, -0.1];       // on the little scale under the chute
const CUP = [0.32, 0.032, -0.01];            // the espresso cup on the drip-tray scale
const JAR_POS = [[-0.86, -0.26], [-0.76, -0.3], [-0.66, -0.26]];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => t * t * (3 - 2 * t);

export async function createEspressoScene(shell) {
  const { gl, canvas } = shell;
  shell.addStyle(CSS);
  const ui = document.createElement('div');
  ui.className = 'scene-ui'; ui.dataset.scene = 'espresso'; ui.hidden = true; ui.innerHTML = HTML;
  shell.root.appendChild(ui);
  const $ = s => ui.querySelector(s);
  let active = false;
  const R = createRenderer(gl);
  const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } })();

  // ---------------- state ----------------
  const st = {
    step: 'beans', jar: saved?.jar ?? 1, setting: saved?.setting ?? 30,
    beans: [],              // in the dosing cup: { x, z, y, a, b, vy, falling }
    hopper: 0, grounds: 0, retained: 0, grinding: false, pouring: false, pourDebt: 0,
    bed: null, tool: 'stir', tamped: false, tamp: 0, tampHold: null, tilt: [0, 0], screen: false,
    pfAt: 'mat', pfT: 1, flushed: false, tare: 0, tared: false,
    shot: null, set: 0, paddle: 0, shotT: 0, stopped: false, after: 0,
    drops: [], auto: false, density: false, dial: 0, seed: (Math.random() * 1e6) | 0, pfOut: 0,
  };
  const dose = () => st.beans.length * BEAN_G;

  // ---------------- the counter and everything that doesn't move ----------------
  function lathe(B, prof, c, col, m, seg = 28, uvScale = 1) {
    for (let k = 0; k < prof.length - 1; k++) {
      const [r0, y0] = prof[k], [r1, y1] = prof[k + 1];
      const dr = r1 - r0, dy = y1 - y0, l = Math.hypot(dr, dy) || 1;
      const nr = dy / l, ny = -dr / l;
      for (let s = 0; s < seg; s++) {
        const a0 = s / seg * Math.PI * 2, a1 = (s + 1) / seg * Math.PI * 2;
        const P = (r, y, a) => [c[0] + Math.cos(a) * r, c[1] + y, c[2] + Math.sin(a) * r];
        const N = a => [Math.cos(a) * nr, ny, Math.sin(a) * nr];
        const v = (r, y, a, u) => B.v(P(r, y, a), N(a), col, m, u * uvScale, y * 20);
        v(r0, y0, a0, s / seg); v(r1, y1, a0, s / seg); v(r1, y1, a1, (s + 1) / seg);
        v(r0, y0, a0, s / seg); v(r1, y1, a1, (s + 1) / seg); v(r0, y0, a1, (s + 1) / seg);
      }
    }
  }
  const box = (B, x0, y0, z0, x1, y1, z1, col, m) => B.box([(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2], [1, 0, 0], [0, 1, 0], [0, 0, 1], col, m);
  const W3 = [1, 1, 1];
  function buildStatic() {
    const B = Builder();
    // counter and wall with a window
    box(B, -1.6, -0.04, -0.52, 1.6, 0, 0.6, W3, 1);
    box(B, -1.6, -0.9, 0.58, 1.6, -0.04, 0.62, [0.3, 0.22, 0.15], 5);
    B.quad([-1.6, 0, -0.52], [1.6, 0, -0.52], [1.6, 1.4, -0.52], [-1.6, 1.4, -0.52], W3, 2);
    B.quad([-1.25, 0.36, -0.515], [-0.15, 0.36, -0.515], [-0.15, 1.12, -0.515], [-1.25, 1.12, -0.515], W3, 11);
    for (const x of [-1.25, -0.7, -0.15]) box(B, x - 0.015, 0.34, -0.52, x + 0.015, 1.14, -0.49, [0.82, 0.8, 0.76], 7);
    for (const y of [0.35, 0.74, 1.13]) box(B, -1.26, y - 0.015, -0.52, -0.14, y + 0.015, -0.49, [0.82, 0.8, 0.76], 7);
    box(B, -1.3, 0.33, -0.52, -0.1, 0.35, -0.44, [0.82, 0.8, 0.76], 7);    // the sill
    // the machine: a steel box, a black top, its group head, gauge and drip tray
    const [gx, gy, gz] = GROUP;
    box(B, 0.1, 0.02, -0.46, 0.54, 0.36, -0.1, W3, 3);
    box(B, 0.1, 0.36, -0.46, 0.54, 0.372, -0.1, W3, 13);
    box(B, 0.12, 0.0, -0.13, 0.52, 0.022, 0.07, W3, 3);                   // drip tray
    for (let k = 0; k < 13; k++) box(B, 0.14, 0.022, -0.11 + k * 0.014, 0.5, 0.024, -0.105 + k * 0.014, W3, 4);
    B.cyl([gx, gy + 0.05, -0.105], [gx, gy + 0.05, gz], 0.03, 0.03, W3, 4, 28);         // neck out of the body
    lathe(B, [[0.0, 0.09], [0.02, 0.088], [0.036, 0.078], [0.047, 0.058], [0.052, 0.03], [0.052, 0.006],
      [0.049, 0.0], [0.043, 0.0], [0.0, 0.0]], [gx, gy, gz], W3, 4, 40);                  // the bell, and the screen below
    lathe(B, [[0.016, 0.09], [0.016, 0.105], [0.0, 0.105]], [gx, gy, gz], W3, 4, 20);     // cap on top
    // gauge on the front, upper left
    lathe(B, [[0.0, 0.012], [0.036, 0.012], [0.036, 0.0]], [0, 0, 0], W3, 4, 28);
    // (rotated into place below)
    const gauge = B.a.splice(B.a.length - 28 * 6 * 2 * 12);
    for (let k = 0; k < gauge.length; k += 12) {
      const x = gauge[k], y = gauge[k + 1], z = gauge[k + 2], nx = gauge[k + 3], ny = gauge[k + 4], nz = gauge[k + 5];
      B.a.push(0.19 + x, 0.29 + z, -0.1 + y, nx, nz, ny, gauge[k + 6], gauge[k + 7], gauge[k + 8], gauge[k + 9], gauge[k + 10], gauge[k + 11]);
    }
    const face = [];
    for (let s = 0; s < 40; s++) {
      const a0 = s / 40 * Math.PI * 2, a1 = (s + 1) / 40 * Math.PI * 2, r = 0.032;
      const p = a => [0.19 + Math.cos(a) * r, 0.29 + Math.sin(a) * r, -0.1 + 0.0125];
      const uv = a => [0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5];
      B.tri([0.19, 0.29, -0.0875], p(a0), p(a1), W3, 12, [0.5, 0.5], uv(a0), uv(a1), [0, 0, 1]);
    }
    void face;
    // the hot-water and steam knobs, a power light
    for (const x of [0.16, 0.48]) { B.cyl([x, 0.25, -0.1], [x, 0.25, -0.07], 0.014, 0.014, W3, 5, 14); }
    // grinder: a matte black body, steel collar, a hopper cup, the chute and a little scale beneath
    const [kx, , kz] = GRINDER;
    lathe(B, [[0.072, 0.0], [0.075, 0.01], [0.075, 0.25], [0.07, 0.26]], [kx, 0, kz], W3, 13, 36);
    lathe(B, [[0.071, 0.0], [0.071, 0.025]], [kx, 0.26, kz], W3, 3, 36);
    lathe(B, [[0.03, 0.0], [0.055, 0.05], [0.058, 0.055]], [kx, 0.285, kz], W3, 4, 32);
    box(B, kx - 0.015, 0.095, kz + 0.06, kx + 0.015, 0.12, kz + 0.11, W3, 3);   // chute
    box(B, kx - 0.11, 0, kz + 0.06, kx + 0.11, 0.008, kz + 0.25, W3, 13);        // its foot
    box(B, DOSE_CUP[0] - 0.05, 0.008, DOSE_CUP[2] - 0.05, DOSE_CUP[0] + 0.05, 0.016, DOSE_CUP[2] + 0.05, W3, 13);  // scale
    // the dosing cup: thin steel
    lathe(B, [[0.025, 0], [0.028, 0.004], [0.03, 0.045], [0.031, 0.047]], DOSE_CUP, W3, 4, 28);
    // jars of beans: stoneware canisters with wooden lids
    JARS.forEach((j, i) => {
      const [x, z] = JAR_POS[i];
      lathe(B, [[0.045, 0], [0.048, 0.005], [0.048, 0.15], [0.044, 0.158]], [x, 0, z], [0.86, 0.83, 0.77], 7, 28);
      lathe(B, [[0.0, 0.175], [0.046, 0.172], [0.047, 0.158], [0.044, 0.156]], [x, 0, z], W3, 5, 28);
      lathe(B, [[0.0, 0.192], [0.012, 0.19], [0.014, 0.175]], [x, 0, z], W3, 5, 16);
    });
    // a tamping mat, a linen towel and a knock box
    box(B, -0.2, 0, 0.02, 0.08, 0.008, 0.24, W3, 6);
    box(B, -0.62, 0, 0.1, -0.36, 0.006, 0.3, [0.82, 0.78, 0.7], 16);
    lathe(B, [[0.06, 0], [0.065, 0.09], [0.06, 0.092], [0.056, 0.01]], [0.72, 0, -0.05], W3, 13, 28);
    B.cyl([0.66, 0.07, -0.05], [0.78, 0.07, -0.05], 0.008, 0.008, W3, 6, 10);
    // a little scale on the drip tray for the cup
    box(B, CUP[0] - 0.045, 0.024, CUP[2] - 0.045, CUP[0] + 0.045, 0.032, CUP[2] + 0.045, W3, 13);
    R.setStatic(B.f32());
  }
  buildStatic();

  // ---------------- things that move ----------------
  function portafilterAt() {
    // resting on the mat, or locked into the group, or travelling between
    const a = st.pfAt === 'group' ? st.pfT : 1 - st.pfT;
    const e = ease(clamp(a, 0, 1));
    const mat = [PF_MAT[0], PF_MAT[1] + BASKET_H, PF_MAT[2]], grp = [GROUP[0], GROUP[1] - 0.0015, GROUP[2]];
    const p = [lerp(mat[0], grp[0], e), lerp(mat[1], grp[1], e) + Math.sin(e * Math.PI) * 0.12, lerp(mat[2], grp[2], e)];
    const handleA = lerp(0, -2.1, e);     // the handle points right on the mat, to the front-left once locked in
    return { p, handleA, e };
  }
  function buildDynamic(time) {
    const B = Builder();
    // portafilter: basket rim (top at p.y), chrome body, walnut handle
    const pf = portafilterAt(), [px, py, pz] = pf.p;
    const R0 = BASKET_R;
    lathe(B, [[R0 + 0.003, 0.0], [R0, -0.001], [R0 - 0.001, -BASKET_H + 0.003], [R0 - 0.004, -BASKET_H]], [px, py, pz], [0.75, 0.75, 0.77], 4, 40);
    lathe(B, [[R0 - 0.002, -BASKET_H - 0.001], [R0 + 0.004, -BASKET_H - 0.005], [R0 + 0.009, -BASKET_H + 0.002], [R0 + 0.01, -0.005],
      [R0 + 0.008, -0.001], [R0 + 0.003, -0.001]], [px, py, pz], W3, 4, 40);
    const ha = pf.handleA, hx = Math.cos(ha), hz = -Math.sin(ha);
    for (const side of [-1, 1]) {      // the lugs that lock into the group
      const ux = -hz * side, uz = hx * side;
      B.box([px + ux * (R0 + 0.012), py - 0.003, pz + uz * (R0 + 0.012)], [0.006, 0.0025, 0.009], [ux, 0, uz], [0, 1, 0], [-uz, 0, ux], W3, 4);
    }
    const at = (d, dy) => [px + hx * d, py + dy, pz + hz * d];
    B.cyl(at(R0 + 0.006, -0.011), at(0.07, -0.015), 0.009, 0.0075, W3, 4, 16);
    B.cyl(at(0.07, -0.015), at(0.078, -0.016), 0.0105, 0.0105, W3, 4, 16);
    B.cyl(at(0.078, -0.016), at(0.18, -0.03), 0.0115, 0.0145, W3, 5, 18);
    // the bed (top) inside the basket and the puck's underside: discs textured from the model
    const bedTop = py - BASKET_H + bedHeight();
    disc(B, [px, bedTop, pz], BASKET_R - 0.0008, 1, (u, v) => bedRelief(u, v));
    disc(B, [px, py - BASKET_H - 0.0005, pz], BASKET_R - 0.004, -1);
    // the paddle on top of the group: lifted for pressure
    const [gx, gy, gz] = GROUP;
    const pa = -0.15 + st.paddle * 1.0;
    const pv = [Math.cos(pa), Math.sin(pa)];
    B.cyl([gx, 0.385, gz - 0.06], [gx, 0.385 + pv[1] * 0.11, gz - 0.06 + pv[0] * 0.11], 0.006, 0.006, W3, 4, 10);
    B.cyl([gx, 0.385 + pv[1] * 0.11, gz - 0.06 + pv[0] * 0.11], [gx, 0.385 + pv[1] * 0.17, gz - 0.06 + pv[0] * 0.17], 0.011, 0.012, W3, 5, 12);
    lathe(B, [[0.016, 0.0], [0.016, 0.02], [0.0, 0.02]], [gx, 0.372, gz - 0.06], W3, 4, 16);
    // gauge needle
    const P = st.shot ? st.shot.pressure : (st.flushing > 0 ? 1.2 : 0);
    st.needle += ((P / 15) * 4.8 - 2.4 - (st.needle ?? -2.4)) * 0.2 || 0;
    if (st.needle === undefined || isNaN(st.needle)) st.needle = -2.4;
    const na = st.needle;
    const c0 = [0.19, 0.29, -0.086], tip = [0.19 + Math.sin(na) * 0.026, 0.29 + Math.cos(na) * 0.026, -0.086];
    B.tri([c0[0] - Math.cos(na) * 0.0016, c0[1] + Math.sin(na) * 0.0016, c0[2]], [c0[0] + Math.cos(na) * 0.0016, c0[1] - Math.sin(na) * 0.0016, c0[2]], tip, [0.5, 0.06, 0.03], 13, [0, 0], [0, 0], [0, 0], [0, 0, 1]);
    // the grind dial: a collar with a marker that turns with the setting
    const da = st.setting / 60 * Math.PI * 1.6 - 0.8;
    const [kx, , kz] = GRINDER;
    box(B, kx + Math.sin(da) * 0.074 - 0.003, 0.262, kz + Math.cos(da) * 0.074 - 0.003, kx + Math.sin(da) * 0.074 + 0.003, 0.282, kz + Math.cos(da) * 0.074 + 0.003, [0.7, 0.2, 0.08], 13);
    // the bellows on the grinder's lid: squashed when puffed
    const puff = st.puff > 0 ? st.puff : 0;
    lathe(B, [[0.045, 0], [0.04, 0.03 - puff * 0.02], [0.02, 0.042 - puff * 0.025], [0, 0.044 - puff * 0.025]], [kx, 0.34, kz], W3, 6, 24);
    // beans in the hopper and grounds in the dosing cup
    if (st.hopper > 0.05) lathe(B, [[0.0, 0.0], [0.035, 0.0], [0.0, 0.012 + st.hopper * 0.0012]], [kx, 0.3, kz], JARS[st.jar].col, 10, 20);
    if (st.grounds > 0.05) {
      const h = 0.01 + st.grounds * 0.0012;
      lathe(B, [[0.0, h], [0.012, h * 0.85], [0.024, h * 0.45], [0.027, 0.004]], DOSE_CUP, groundsCol(), 9, 24);
    }
    // beans: little ellipsoids with a crease
    for (const b of st.beans) bean(B, b);
    for (const d of st.drops) if (d.bean) bean(B, d);
    // the chosen jar, lifted and tipped over the dosing cup while pouring
    if (st.pourT > 0) {
      const t = ease(st.pourT), [jx, jz] = JAR_POS[st.jar];
      const c = [lerp(jx, DOSE_CUP[0] - 0.07, t), lerp(0, 0.1, t), lerp(jz, DOSE_CUP[2], t)];
      const tilt = t * 1.9;
      const ax = [Math.cos(tilt), Math.sin(tilt), 0], ay = [-Math.sin(tilt), Math.cos(tilt), 0];
      const tmp = Builder();
      lathe(tmp, [[0.045, 0], [0.048, 0.005], [0.048, 0.15], [0.044, 0.158]], [0, 0, 0], [0.86, 0.83, 0.77], 7, 24);
      for (let k = 0; k < tmp.a.length; k += 12) {
        const x = tmp.a[k], y = tmp.a[k + 1], z = tmp.a[k + 2], nx = tmp.a[k + 3], ny = tmp.a[k + 4], nz = tmp.a[k + 5];
        B.a.push(c[0] + ax[0] * x + ay[0] * y, c[1] + ax[1] * x + ay[1] * y, c[2] + z, ax[0] * nx + ay[0] * ny, ax[1] * nx + ay[1] * ny, nz, ...tmp.a.slice(k + 6, k + 12));
      }
    }
    // the tamper while tamping; the WDT tool while stirring
    if (st.step === 'prep' && st.pfAt === 'mat') {
      if (st.tool === 'tamp' && (st.tampHold || st.tampLift > 0)) {
        const down = st.tampHold ? 1 : st.tampLift;
        const ty = py - BASKET_H + bedHeight() + 0.002 + (1 - down) * 0.03;
        const [ox, oz] = st.tampHold ? st.tampHold.off : [0, 0];
        lathe(B, [[0.0, 0.0], [BASKET_R - 0.0004, 0.0], [BASKET_R - 0.0004, 0.012], [0.02, 0.016], [0.016, 0.05], [0.022, 0.09], [0.0, 0.1]], [px + ox * 0.002, ty, pz + oz * 0.002], W3, 5, 32);
      }
      if (st.tool === 'stir' && st.stirAt) {
        const [sx, sz] = st.stirAt;
        const wx = px + sx * BASKET_R, wz = pz + sz * BASKET_R;
        for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2 + time * 3; B.cyl([wx + Math.cos(a) * 0.004, py - BASKET_H + 0.002, wz + Math.sin(a) * 0.004], [wx, py + 0.03, wz], 0.0004, 0.0004, W3, 4, 4); }
        B.cyl([wx, py + 0.03, wz], [wx, py + 0.09, wz], 0.007, 0.008, W3, 5, 12);
      }
    }
    // the cup and the coffee in it
    lathe(B, [[0.0, 0.0], [0.024, 0.0], [0.026, 0.004], [0.034, 0.03], [0.037, 0.058], [0.0355, 0.059], [0.032, 0.03], [0.022, 0.008], [0.0, 0.007]], CUP, [0.95, 0.94, 0.92], 7, 32);
    B.cyl([CUP[0] + 0.035, CUP[1] + 0.045, CUP[2]], [CUP[0] + 0.05, CUP[1] + 0.03, CUP[2]], 0.004, 0.004, [0.95, 0.94, 0.92], 7, 8);
    const ml = st.shot ? st.shot.cup : 0;
    if (ml > 0.2) {
      // a bowl that widens upward: volume to height by stacking rings
      let h = 0.007, v = 0;
      while (v < ml && h < 0.056) { const r = 0.022 + (h - 0.007) * 0.24; v += Math.PI * r * r * 0.0005 * 1e6; h += 0.0005; }
      const r = 0.022 + (h - 0.007) * 0.24;
      const crema = st.shot.crema > 0 ? clamp(st.shot.crema / 1.6, 0, 1) : 0;
      const col = [lerp(0.06, 0.42, crema), lerp(0.025, 0.24, crema), lerp(0.012, 0.11, crema)];
      disc(B, [CUP[0], CUP[1] + h, CUP[2]], r, 1, null, col, 15);
    }
    R.setDynamic(B.f32());
  }
  function bean(B, b) {
    const s = 0.0055, [x, y, z] = [b.x, b.y, b.z];
    const ca = Math.cos(b.a), sa = Math.sin(b.a);
    const col = JARS[b.jar ?? st.jar].col;
    const N = 6, M = 4;
    const P = (i, j) => {
      const u = i / N * Math.PI * 2, v = j / M * Math.PI - Math.PI / 2;
      let lx = Math.cos(v) * Math.cos(u) * s, ly = Math.sin(v) * s * 0.55, lz = Math.cos(v) * Math.sin(u) * s * 0.72;
      if (ly > 0 && Math.abs(lz) < s * 0.15) ly *= 0.6;     // the crease
      return [x + lx * ca - lz * sa, y + ly + s * 0.5, z + lx * sa + lz * ca];
    };
    for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) {
      const a = P(i, j), b2 = P(i + 1, j), c = P(i + 1, j + 1), d = P(i, j + 1);
      B.tri(a, b2, c, col, 10); B.tri(a, c, d, col, 10);
    }
  }
  // a flat disc, facing up (dir 1) or down (-1), textured by the puck texture unless given a colour
  function disc(B, c, r, dir, relief, col, mat = 14) {
    const seg = 40, rings = relief ? 8 : 1;
    const P = (rr, a) => {
      const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
      const h = relief ? relief(x / BASKET_R, z / BASKET_R) : 0;
      return [c[0] + x, c[1] + h, c[2] + z];
    };
    const UV = (rr, a) => [0.5 + Math.cos(a) * rr / r * 0.5, 0.5 + Math.sin(a) * rr / r * 0.5];
    for (let k = 0; k < rings; k++) for (let s = 0; s < seg; s++) {
      const a0 = s / seg * Math.PI * 2, a1 = (s + 1) / seg * Math.PI * 2, r0 = r * k / rings, r1 = r * (k + 1) / rings;
      const t = [P(r0, a0), P(r1, a0), P(r1, a1), P(r0, a1)], u = [UV(r0, a0), UV(r1, a0), UV(r1, a1), UV(r0, a1)];
      const n = [0, dir, 0], cc = col || W3;
      if (dir > 0) { B.tri(t[0], t[2], t[1], cc, mat, u[0], u[2], u[1], relief ? undefined : n); B.tri(t[0], t[3], t[2], cc, mat, u[0], u[3], u[2], relief ? undefined : n); }
      else { B.tri(t[0], t[1], t[2], cc, mat, u[0], u[1], u[2], n); B.tri(t[0], t[2], t[3], cc, mat, u[0], u[2], u[3], n); }
    }
  }
  const groundsCol = () => { const c = JARS[st.jar].col; return [c[0] * 1.25 + 0.04, c[1] * 1.25 + 0.025, c[2] * 1.2 + 0.015]; };
  // how high the grounds stand in the basket: loose and mounded before tamping, flat after
  function bedHeight() {
    if (!st.bed) return 0.0005;
    const d = st.bed.dose;
    return st.tamped ? d / 0.47 / (Math.PI * 290 * 290 / 100) * 0.01 * 1.0 : d / 0.33 / (Math.PI * 290 * 290 / 100) * 0.01 * (1 - st.tamp * 0.28);
  }
  function bedRelief(x, z) {
    if (!st.bed) return 0;
    if (st.tamped) return (st.tilt[0] * x + st.tilt[1] * z) * 0.0005;
    const m = sampleBed(x, z);
    return (m - 1) * 0.006 * (1 - st.tamp * 0.8);
  }
  function sampleBed(x, z) {
    const fi = (x + 1) / 2 * NC - 0.5, fj = (z + 1) / 2 * NC - 0.5;
    const i = clamp(Math.floor(fi), 0, NC - 2), j = clamp(Math.floor(fj), 0, NC - 2), u = clamp(fi - i, 0, 1), v = clamp(fj - j, 0, 1);
    const m = st.bed.m, g = (a, b) => m[a + b * NC] || 1;
    return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v;
  }

  // the puck texture: the bed from above while preparing, the underside while pulling
  function updatePuckTex() {
    const gc = groundsCol();
    if (st.step === 'pull' || st.step === 'taste') {
      const S = st.shot;
      const cols = new Map();
      if (S) for (const c of S.cols) cols.set(c.i + c.j * NC, c);
      const meanQ = S ? Math.max(1e-6, S.cols.reduce((a, c) => a + c.q, 0) / S.cols.length) : 1;
      R.setPuck((fi, fj) => {
        const i = Math.floor(fi), j = Math.floor(fj);
        const c = cols.get(i + j * NC);
        if (!c) return [0.5, 0.5, 0.52, 1];                          // the steel of the basket
        // looking up through the basket's holes: dry grounds, then dark wet coffee beading through
        const wet = clamp(c.wet / 10, 0, 1);
        const through = c.wet >= 10 ? 1 : 0;
        const conc = S.lastConc;
        const run = clamp(c.q / meanQ, 0, 4);
        let col = [gc[0] * 1.1, gc[1] * 1.1, gc[2] * 1.1];
        col = col.map((v, k) => lerp(v, [0.07, 0.035, 0.02][k], wet * 0.7));
        if (through) {
          // the colour of what drips: dark when strong, paler as it thins, blond streaks where it races
          const s = clamp(conc / 0.12, 0, 1), pale = clamp((run - 1.6) / 2, 0, 1);
          const liq = [lerp(0.55, 0.12, s), lerp(0.32, 0.05, s), lerp(0.14, 0.02, s)];
          const blond = [0.85, 0.6, 0.3];
          col = liq.map((v, k) => lerp(v, blond[k], pale * 0.8));
        }
        // the basket's holes: a fine grid of steel
        const hole = ((fi * 7) % 1 < 0.55 && (fj * 7) % 1 < 0.55) ? 1 : 0.55;
        return [col[0] * hole, col[1] * hole, col[2] * hole, through ? 1 : wet * 0.5];
      });
    } else if (st.bed) {
      const m = st.bed.m;
      R.setPuck((fi, fj) => {
        const i = Math.floor(fi), j = Math.floor(fj);
        if (!inBasket(i, j)) return [0.3, 0.3, 0.3, 0];
        const v = sampleBed(fi / NC * 2 - 1, fj / NC * 2 - 1);
        if (st.density) {
          // dense → red, thin → blue, even → neutral
          const d = clamp((v - 1) * 6, -1, 1);
          return d > 0 ? [0.5 + 0.4 * d, 0.45 - 0.2 * d, 0.4 - 0.25 * d, 0] : [0.5 + 0.1 * d, 0.48 + 0.05 * d, 0.45 - 0.4 * d, 0];
        }
        const stirred = st.bed.stirred[i + j * NC] || 0;
        const k = st.tamped ? 1.0 : 0.9 + 0.12 * (v - 1) - 0.05 * stirred;
        return [gc[0] * k * 1.25, gc[1] * k * 1.25, gc[2] * k * 1.25, st.tamped ? 0.15 : 0];
      });
    } else R.setPuck(() => [0.55, 0.55, 0.57, 0.3]);
  }

  // ---------------- the coffee stream and drops ----------------
  function buildLiquid(time, eye) {
    const out = [];
    const S = st.shot;
    const [gx, , gz] = GROUP;
    const pf = portafilterAt();
    const y0 = pf.p[1] - BASKET_H - 0.001;
    const surf = CUP[1] + 0.01 + (S ? Math.min(0.04, S.cup * 0.0008) : 0);
    // a ribbon from a to b, w0 → w1 wide, facing the camera
    const ribbon = (a, b, w0, w1, s0, cr, n = 10) => {
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
      const toEye = [eye[0] - mid[0], eye[1] - mid[1], eye[2] - mid[2]];
      let sx = dy * toEye[2] - dz * toEye[1], sy = dz * toEye[0] - dx * toEye[2], sz = dx * toEye[1] - dy * toEye[0];
      const l = Math.hypot(sx, sy, sz) || 1; sx /= l; sy /= l; sz /= l;
      for (let k = 0; k < n; k++) {
        const t0 = k / n, t1 = (k + 1) / n;
        const P = (t, side) => { const w = lerp(w0, w1, Math.sqrt(t)) * side; return [a[0] + dx * t + sx * w, a[1] + dy * t + sy * w, a[2] + dz * t + sz * w]; };
        const V = (t, side) => { const p = P(t, side); out.push(p[0], p[1], p[2], side, t, s0, cr); };
        V(t0, -1); V(t0, 1); V(t1, 1); V(t0, -1); V(t1, 1); V(t1, -1);
      }
    };
    if (S && S.flow > 0.35 && !S.done) {
      // one stream: a cone off the puck narrowing to a thread, width from the flow
      const strength = clamp(S.lastConc / 0.12, 0, 1), cr = clamp(S.co2 * 1.6, 0, 1);
      const wTop = BASKET_R * clamp(S.wetFrac, 0.2, 0.9) * 0.6, wJet = 0.0011 + 0.0008 * Math.sqrt(S.flow);
      const wob = Math.sin(time * 7) * 0.0004;
      ribbon([gx, y0, gz], [gx + wob, y0 - 0.012, gz], wTop, wJet * 1.2, strength, cr, 6);
      ribbon([gx + wob, y0 - 0.012, gz], [gx, surf, gz], wJet * 1.2, wJet, strength, cr, 16);
    }
    for (const d of st.drops) if (!d.bean) {
      const r = d.r;
      ribbon([d.x, d.y + r, d.z], [d.x, d.y - r * (1 + d.vy * -0.02), d.z], r, r * 0.6, d.s, 0, 2);
    }
    R.setLiquid(new Float32Array(out));
  }
  function stepDrops(dt) {
    const S = st.shot;
    const pf = portafilterAt();
    const y0 = pf.p[1] - BASKET_H - 0.001;
    // while the flow is light, drops bead off the columns that have wet through
    if (S && !S.done && S.flow > 0.005 && S.flow < 0.6) {
      st.dropDebt = (st.dropDebt || 0) + dt * S.flow * 14;
      const flowing = S.cols.filter(c => c.wet >= 10 && c.q > 0);
      while (st.dropDebt > 1 && flowing.length) {
        st.dropDebt -= 1;
        const c = flowing[(Math.random() * flowing.length) | 0];
        st.drops.push({ x: GROUP[0] + c.x * BASKET_R * 0.95, y: y0, z: GROUP[2] + c.y * BASKET_R * 0.95, vy: 0, vx: 0, vz: 0, r: 0.0018, s: clamp(S.lastConc / 0.12, 0, 1), hang: 0.2 + Math.random() * 0.5 });
      }
    }
    // a channel spits fine sprays sideways
    if (S && !S.done && S.channel > 0.25 && Math.random() < dt * 20 * S.channel) {
      const c = S.cols.reduce((a, b) => (b.q > a.q ? b : a));
      st.drops.push({ x: GROUP[0] + c.x * BASKET_R, y: y0, z: GROUP[2] + c.y * BASKET_R, vy: 0.1, vx: c.x * 0.5 + (Math.random() - 0.5) * 0.3, vz: c.y * 0.5 + 0.2, r: 0.0008, s: 0.6, hang: 0 });
      sound.spit();
    }
    for (const d of st.drops) {
      if (d.hang > 0) { d.hang -= dt; continue; }
      d.vy -= 9.8 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
      if (d.bean) {
        const floor = DOSE_CUP[1] + 0.004 + Math.min(0.03, st.beans.length * 0.00025);
        if (d.y <= floor && Math.hypot(d.x - DOSE_CUP[0], d.z - DOSE_CUP[2]) < 0.03) { d.y = floor; d.dead = true; st.beans.push(d); d.falling = false; sound.bean(); }
      }
      if (d.y < CUP[1] + 0.01 && !d.bean) { d.dead = true; if (Math.random() < 0.5) sound.drip(); }
      if (d.y < -0.05) d.dead = true;
    }
    st.drops = st.drops.filter(d => !d.dead);
  }

  // ---------------- camera ----------------
  const VIEWS = {
    beans: { eye: [-0.6, 0.55, 0.55], at: [-0.6, 0.06, -0.18] },
    grind: { eye: [-0.3, 0.5, 0.48], at: [-0.42, 0.13, -0.16] },
    prep: { eye: [PF_MAT[0] + 0.015, 0.25, PF_MAT[2] + 0.14], at: [PF_MAT[0] + 0.02, 0.0, PF_MAT[2] - 0.01] },
    pull: { eye: [0.5, 0.12, 0.36], at: [0.31, 0.14, -0.04] },
    taste: { eye: [0.45, 0.2, 0.07], at: [0.32, 0.055, -0.01] },
  };
  const cam = { eye: [...VIEWS.beans.eye], at: [...VIEWS.beans.at], vp: null };
  function stepCamera(dt) {
    const v = VIEWS[st.step], k = 1 - Math.exp(-dt * 2.2);
    for (let i = 0; i < 3; i++) { cam.eye[i] += (v.eye[i] - cam.eye[i]) * k; cam.at[i] += (v.at[i] - cam.at[i]) * k; }
    const aspect = shell.w / shell.h;
    // narrow screens: step back so the station still fits
    const back = aspect < 1 ? 1 + (1 - aspect) * 0.9 : 1;
    const e = cam.eye.map((x, i) => cam.at[i] + (x - cam.at[i]) * back);
    cam.vp = M4.mul(M4.perspective(42 * Math.PI / 180, aspect, 0.01, 20), M4.lookAt(e, cam.at));
    cam.e = e;
  }
  const project = p => {
    const m = cam.vp, x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    return [(x / w * 0.5 + 0.5) * shell.w, (0.5 - y / w * 0.5) * shell.h, w];
  };
  // hit areas: a world point and a radius, tested in screen space
  function hit(px, py, p, r) {
    const a = project(p), b = project([p[0] + r, p[1], p[2]]);
    if (a[2] <= 0) return false;
    const rr = Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), 26 * shell.dpr);
    return Math.hypot(px - a[0], py - a[1]) < rr;
  }

  // ---------------- the steps ----------------
  const bar = $('#e-bar'), hintEl = $('#e-hint'), card = $('#e-card');
  let hintText = '';
  function hint(t) { if (t !== hintText) { hintText = t; hintEl.textContent = t; } }
  function buttons(list) {
    bar.innerHTML = '';
    for (const b of list) {
      if (b === '|') { const s = document.createElement('span'); s.className = 'sep'; bar.appendChild(s); continue; }
      const el = document.createElement('button');
      el.textContent = b.label; if (b.cls) el.className = b.cls;
      if (b.pressed !== undefined) el.setAttribute('aria-pressed', b.pressed);
      if (b.disabled) el.disabled = true;
      el.addEventListener('click', e => { e.stopPropagation(); shell.audio.start(); b.on(); });
      bar.appendChild(el);
    }
  }
  function go(step) {
    st.step = step;
    ui.querySelectorAll('#e-steps span').forEach(s => {
      const order = ['beans', 'grind', 'prep', 'pull', 'taste'];
      s.className = s.dataset.s === step ? 'on' : order.indexOf(s.dataset.s) < order.indexOf(step) ? 'done' : '';
    });
    card.hidden = step !== 'taste';
    refresh();
    save();
  }
  function refresh() {
    const s = st.step;
    if (s === 'beans') {
      buttons([
        ...JARS.map((j, i) => ({ label: j.name, pressed: st.jar === i, on: () => { if (!st.beans.length) { st.jar = i; refresh(); } } })),
        '|',
        { label: 'Empty', disabled: !st.beans.length, on: () => { st.beans = []; refresh(); } },
        { label: 'Grind →', cls: 'go', disabled: dose() < 12, on: () => { st.hopper = dose(); st.hopperBeans = st.beans.length; st.beans = []; go('grind'); sound.pourHopper(); } },
      ]);
      hint(dose() < 1 ? 'Press and hold a jar to pour beans onto the scale. Tap it for one bean.' : `${dose().toFixed(1)} g. Most recipes use 18 g.`);
    } else if (s === 'grind') {
      buttons([
        { label: '− Finer', on: () => setDial(st.setting - 1) },
        { label: '+ Coarser', on: () => setDial(st.setting + 1) },
        '|',
        { label: 'Prep →', cls: 'go', disabled: st.hopper > 0.05 || st.grounds < 5, on: () => toBasket() },
      ]);
      hint(st.hopper > 0.05 ? 'Hold the grinder to grind. Drag sideways on it, or use the buttons, to set the grind.' :
        st.retained > 0.05 ? 'A little is still in the chute. Tap the bellows on top to puff it out.' : 'Ground. On to the basket.');
    } else if (s === 'prep') {
      buttons([
        { label: 'Stir', pressed: st.tool === 'stir', disabled: st.tamped, on: () => { st.tool = 'stir'; refresh(); } },
        { label: 'Tamp', pressed: st.tool === 'tamp', disabled: st.tamped, on: () => { st.tool = 'tamp'; refresh(); } },
        { label: st.screen ? 'Screen ✓' : 'Puck screen', pressed: st.screen, disabled: !st.tamped, on: () => { st.screen = !st.screen; refresh(); } },
        '|',
        { label: 'To the machine →', cls: 'go', disabled: !st.tamped, on: () => go('pull') },
      ]);
      hint(st.tamped ? (Math.hypot(...st.tilt) > 0.8 ? 'Tamped, but a little crooked.' : 'Tamped level.') + ' On to the machine.' :
        st.tool === 'stir' ? 'Stir the grounds with the needles: drag in small circles all over the bed.' :
          'Press and hold in the middle to tamp, until it clicks. Pressing off-centre tips the tamper.');
    } else if (s === 'pull') {
      const locked = st.pfAt === 'group' && st.pfT >= 1;
      const pulling = st.shot && !st.stopped;
      buttons([
        { label: 'Flush', disabled: locked, on: () => { st.flushing = 1.8; st.flushed = true; sound.flush(); } },
        { label: locked ? 'Locked in' : 'Lock in', disabled: locked || st.pfAt === 'group', on: () => { st.pfAt = 'group'; st.pfT = 0; sound.lock(); } },
        { label: st.tared ? 'Tared' : 'Tare scale', disabled: !locked || st.tared || !!st.shot, on: () => { st.tared = true; refresh(); sound.beep(); } },
        '|',
        { label: 'Taste →', cls: 'go', disabled: !(st.shot && st.stopped && st.after > 2), on: () => { showCard(); go('taste'); } },
      ]);
      hint(!locked ? (st.flushed ? 'Lock the portafilter into the group.' : 'Flush the group to clear old grounds and steady its heat, then lock in.') :
        !st.tared ? 'Tare the scale under the cup.' :
          !st.shot ? 'Lift the paddle gently to pre-infuse, wait for the first drops, then raise it to 9 bar.' :
            pulling ? (st.shot.firstDrip === null ? 'Pre-infusing… wait for drops on the underside.' : 'Stop at about twice the dose: lower the paddle.') :
              'Let it finish dripping.');
    } else if (s === 'taste') {
      buttons([{ label: 'Go again', cls: 'go', on: () => again() }]);
      hint('');
    }
  }
  function setDial(v) { st.setting = clamp(Math.round(v), 0, 60); sound.dial(); save(); }
  function toBasket() {
    // tip the dosing cup into the basket: the grounds fall in a mound with the grinder's clumps
    const g = grindOf(st.setting);
    st.bed = makeBed(g, st.seed);
    st.bed.dose = st.grounds;
    st.grounds = 0;
    st.tamped = false; st.tamp = 0; st.tilt = [0, 0]; st.tool = 'stir';
    sound.tip();
    go('prep');
  }
  function again() {
    sound.knock();
    st.shot = null; st.bed = null; st.stopped = false; st.after = 0; st.set = 0; st.paddle = 0; st.tared = false; st.flushed = false;
    st.pfAt = 'mat'; st.pfT = 1; st.tamped = false; st.tamp = 0; st.screen = false; st.drops = []; st.seed = (Math.random() * 1e6) | 0;
    st.pfOut = 0;
    card.hidden = true;
    go('beans');
    if (st.auto) autoPrep();
  }
  // "Barista does the prep": weigh 18 g, grind, stir well and tamp level
  function autoPrep() {
    st.beans = []; for (let i = 0; i < Math.round(18 / BEAN_G); i++) st.beans.push({ x: 0, y: 0, z: 0, a: 0, jar: st.jar });
    st.grounds = dose(); st.beans = []; st.hopper = 0; st.retained = 0;
    const g = grindOf(st.setting);
    st.bed = makeBed(g, st.seed); st.bed.dose = st.grounds; st.grounds = 0;
    for (let p = 0; p < 6; p++) for (let a = 0; a < 60; a++) { const r = 0.85 * (a % 20) / 19, t = a * 2.4 + p; stir(st.bed, Math.cos(t) * r, Math.sin(t) * r); }
    st.tamped = true; st.tamp = 1; st.tilt = [0, 0];
    go('pull');
  }

  function startShot() {
    const g = grindOf(st.setting), j = JARS[st.jar];
    st.shot = createShot({ dose: st.bed.dose, grind: g, bed: st.bed, tilt: st.tilt, tamp: 14 * st.tamp + 2, roastDays: j.days, roast: j.roast, screen: st.screen, coldPF: st.flushed ? 0.15 : 0.6, seed: st.seed });
    st.stopped = false; st.after = 0;
  }

  function showCard() {
    const T = st.shot.taste(), j = JARS[st.jar];
    const f1 = v => v.toFixed(1);
    card.innerHTML = `
      <h2>${j.name}</h2>
      <div class="words">${T.words.join(', ')}</div>
      <dl>
        <dt>In</dt><dd>${f1(st.bed.dose)} g, grind ${st.setting}</dd>
        <dt>Out</dt><dd>${f1(st.shot.cup)} g in ${f1(st.shotT)} s (1 : ${f1(T.ratio)})</dd>
        <dt>Strength</dt><dd>${f1(T.tds)}% dissolved coffee</dd>
        <dt>Extraction</dt><dd>${f1(T.ey)}% of the grounds</dd>
      </dl>
      <div class="hint">${T.hint}</div>
      <div class="row"><button class="light" id="e-close">Look at the cup</button><button id="e-again">Go again</button></div>`;
    card.querySelector('#e-again').addEventListener('click', e => { e.stopPropagation(); again(); });
    card.querySelector('#e-close').addEventListener('click', e => { e.stopPropagation(); card.hidden = true; });
    sound.sip();
  }

  // ---------------- input ----------------
  const pos = e => [e.clientX * shell.dpr, e.clientY * shell.dpr];
  let drag = null;
  canvas.addEventListener('pointerdown', e => {
    if (!active || e.button > 0) return;
    closePanel();
    const [x, y] = pos(e);
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    const s = st.step;
    if (s === 'beans') {
      JAR_POS.forEach(([jx, jz], i) => {
        if (drag || !hit(x, y, [jx, 0.09, jz], 0.06)) return;
        if (st.beans.length && i !== st.jar) return;
        st.jar = i; drag = { kind: 'jar', t: performance.now() }; st.pouring = false;
        refresh();
      });
    } else if (s === 'grind') {
      if (hit(x, y, [GRINDER[0], 0.37, GRINDER[2]], 0.04)) { st.puff = 1; puffBellows(); return; }
      if (hit(x, y, [GRINDER[0], 0.18, GRINDER[2]], 0.09)) drag = { kind: 'grinder', x, y, s0: st.setting, moved: false, t: performance.now() };
    } else if (s === 'prep' && st.bed && !st.tamped) {
      const b = toBasketXY(x, y);
      if (!b) return;
      if (st.tool === 'stir') { drag = { kind: 'stir' }; st.stirAt = b; stir(st.bed, b[0], b[1]); sound.stir(); }
      else { drag = { kind: 'tamp' }; st.tampHold = { off: b, t: 0, clicked: false }; }
    } else if (s === 'pull' && st.pfAt === 'group' && st.pfT >= 1 && st.tared) {
      if (hit(x, y, [GROUP[0], 0.42, GROUP[2] - 0.02], 0.08) || hit(x, y, [GROUP[0], 0.3, GROUP[2]], 0.12)) drag = { kind: 'paddle', y, p0: st.paddle };
    }
    if (drag) document.body.classList.add('e-grab');
  });
  canvas.addEventListener('pointermove', e => {
    if (!active || !drag) return;
    const [x, y] = pos(e);
    if (drag.kind === 'grinder') {
      if (Math.abs(x - drag.x) > 12 * shell.dpr) drag.moved = true;
      if (drag.moved) { const v = drag.s0 + (x - drag.x) / (14 * shell.dpr); if (Math.round(v) !== st.setting) setDial(v); }
    } else if (drag.kind === 'stir') {
      const b = toBasketXY(x, y);
      if (b) { st.stirAt = b; stir(st.bed, b[0], b[1]); if (Math.random() < 0.15) sound.stir(); }
    } else if (drag.kind === 'tamp') {
      const b = toBasketXY(x, y); if (b) st.tampHold.off = b;
    } else if (drag.kind === 'paddle') {
      st.paddle = clamp(drag.p0 + (drag.y - y) / (shell.h * 0.35), 0, 1);
    }
  });
  const up = () => {
    if (!drag) return;
    if (drag.kind === 'jar') {
      // a tap drops one bean; a hold has been pouring
      if (performance.now() - drag.t < 250 && !st.pouring) dropBean();
      st.pouring = false;
    } else if (drag.kind === 'grinder') { st.grinding = false; }
    else if (drag.kind === 'stir') st.stirAt = null;
    else if (drag.kind === 'tamp') finishTamp();
    drag = null;
    document.body.classList.remove('e-grab');
    refresh();
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  addEventListener('keydown', e => {
    if (!active || e.repeat) return;
    if (st.step === 'grind' && (e.key === '-' || e.key === 'ArrowLeft')) setDial(st.setting - 1);
    if (st.step === 'grind' && (e.key === '=' || e.key === '+' || e.key === 'ArrowRight')) setDial(st.setting + 1);
  });

  // a screen point to the bed in the basket, in basket units (-1..1), or null
  function toBasketXY(x, y) {
    const pf = portafilterAt();
    const c = project([pf.p[0], pf.p[1] - BASKET_H + bedHeight(), pf.p[2]]);
    const ex = project([pf.p[0] + BASKET_R, pf.p[1] - BASKET_H + bedHeight(), pf.p[2]]);
    const ez = project([pf.p[0], pf.p[1] - BASKET_H + bedHeight(), pf.p[2] + BASKET_R]);
    // solve the 2 × 2 map from basket units to screen
    const ax = ex[0] - c[0], ay = ex[1] - c[1], bx = ez[0] - c[0], by = ez[1] - c[1];
    const det = ax * by - ay * bx;
    if (Math.abs(det) < 1) return null;
    const dx = x - c[0], dy = y - c[1];
    const u = (dx * by - dy * bx) / det, v = (ax * dy - ay * dx) / det;
    if (u * u + v * v > 1.4) return null;
    const r = Math.hypot(u, v);
    return r > 0.95 ? [u / r * 0.95, v / r * 0.95] : [u, v];
  }
  function finishTamp() {
    const h = st.tampHold;
    st.tampHold = null;
    st.tampLift = 1;
    if (!h) return;
    if (st.tamp >= 0.5) {
      st.tamped = true;
      // pressing off-centre tips the tamper: mm of rise across the puck
      const [ox, oz] = h.off;
      // a hand self-levels a little: only a clearly off-centre press tips the tamper
      const r = Math.hypot(ox, oz), k = r > 0.2 ? (r - 0.2) / r * 3.0 : 0;
      st.tilt = [-ox * k, -oz * k];
      sound.tampDone();
    }
  }
  function dropBean(vx = 0) {
    const [jx] = [DOSE_CUP[0] - 0.012];
    st.drops.push({ bean: true, jar: st.jar, x: jx + (Math.random() - 0.5) * 0.01, y: 0.15, z: DOSE_CUP[2] + (Math.random() - 0.5) * 0.012, vx: vx + (Math.random() - 0.5) * 0.05, vy: 0, vz: (Math.random() - 0.5) * 0.05, a: Math.random() * 6.28, hang: 0 });
  }
  function puffBellows() {
    sound.puff();
    if (st.retained > 0) { st.grounds += st.retained; st.retained = 0; }
    refresh();
  }

  // settings
  const panel = $('#e-panel'), setBtn = $('#e-set');
  function closePanel() { panel.hidden = true; setBtn.setAttribute('aria-expanded', 'false'); }
  setBtn.addEventListener('click', e => { e.stopPropagation(); panel.hidden = !panel.hidden; setBtn.setAttribute('aria-expanded', String(!panel.hidden)); });
  panel.addEventListener('pointerdown', e => e.stopPropagation());
  $('#e-auto').checked = st.auto = !!saved?.auto;
  $('#e-auto').addEventListener('change', e => { st.auto = e.target.checked; save(); if (st.auto && ['beans', 'grind', 'prep'].includes(st.step)) autoPrep(); });
  $('#e-density').addEventListener('change', e => { st.density = e.target.checked; });

  function save() { try { localStorage.setItem(KEY, JSON.stringify({ jar: st.jar, setting: st.setting, auto: st.auto })); } catch {} }

  // ---------------- sound ----------------
  const sound = (() => {
    const A = shell.audio;
    let bus, motor, motorG, motorF, pump, pumpG, crunchDebt = 0, room;
    function build() {
      if (bus || !A.ctx) return;
      const ac = A.ctx;
      bus = A.bus('espresso');
      // grinder motor: a buzzy saw tone through a low-pass, and its load
      motor = ac.createOscillator(); motor.type = 'sawtooth'; motor.frequency.value = 95;
      motorF = ac.createBiquadFilter(); motorF.type = 'lowpass'; motorF.frequency.value = 700;
      motorG = ac.createGain(); motorG.gain.value = 0;
      motor.connect(motorF).connect(motorG).connect(bus); motor.start();
      // the pump: a vibratory buzz at mains frequency, and its hiss through the water
      pump = ac.createOscillator(); pump.type = 'square'; pump.frequency.value = 50;
      const pf = ac.createBiquadFilter(); pf.type = 'bandpass'; pf.frequency.value = 300; pf.Q.value = 1.5;
      pumpG = ac.createGain(); pumpG.gain.value = 0;
      pump.connect(pf).connect(pumpG).connect(bus); pump.start();
      // a quiet kitchen: low room tone
      room = ac.createGain(); room.gain.value = 0.012;
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 300;
      A.loop(A.brown, null).connect(lp).connect(room).connect(bus);
    }
    const on = () => { if (!A.ctx || !A.on || !active) return false; build(); return !!bus; };
    const now = () => A.ctx.currentTime;
    return {
      step(dt) {
        if (!A.ctx) return;
        build();
        const t = now();
        const load = st.grinding ? 1 : 0;
        motorG.gain.setTargetAtTime(load * 0.05, t, 0.05);
        motor.frequency.setTargetAtTime(st.grinding ? 92 - (st.hopper > 0 ? 9 : 0) : 60, t, 0.1);
        motorF.frequency.setTargetAtTime(st.hopper > 0 ? 900 : 600, t, 0.1);
        if (st.grinding && st.hopper > 0 && on()) {
          crunchDebt += dt * 70;
          while (crunchDebt > 1) { crunchDebt -= 1; A.burst(bus, t + Math.random() * 0.02, 1500 + Math.random() * 3500, 3, 0.05 + Math.random() * 0.05, 0.012); }
        }
        const P = st.shot && !st.stopped ? st.shot.pressure : st.flushing > 0 ? 1 : 0;
        pumpG.gain.setTargetAtTime(P > 0.1 ? 0.03 + 0.012 * P : 0, t, 0.06);
        pump.frequency.setTargetAtTime(48 + P * 0.6, t, 0.1);
      },
      bean() { if (on()) A.burst(bus, now(), 2500 + Math.random() * 3000, 8, 0.06, 0.03, 0.0005); },
      pourHopper() { if (!on()) return; for (let i = 0; i < 30; i++) A.burst(bus, now() + i * 0.015 + Math.random() * 0.02, 2000 + Math.random() * 3000, 6, 0.04, 0.03); },
      dial() { if (on()) A.burst(bus, now(), 4200, 10, 0.05, 0.015, 0.0004); },
      puff() { if (on()) { A.burst(bus, now(), 600, 0.7, 0.25, 0.2, 0.01); A.tone(bus, now(), 140, 0.05, 0.12, 0.005, 90); } },
      tip() { if (!on()) return; A.tone(bus, now(), 900, 0.05, 0.08, 0.001, 700); for (let i = 0; i < 12; i++) A.burst(bus, now() + 0.05 + Math.random() * 0.25, 800 + Math.random() * 1500, 1, 0.03, 0.05); },
      stir() { if (on()) A.burst(bus, now(), 5000 + Math.random() * 3000, 3, 0.012, 0.02); },
      tampClick() { if (on()) { A.tone(bus, now(), 2600, 0.08, 0.03, 0.0005, 2400); A.burst(bus, now(), 3500, 8, 0.1, 0.02, 0.0003); } },
      tampDone() { if (on()) A.tone(bus, now(), 180, 0.08, 0.08, 0.002, 120); },
      flush() { if (!on()) return; const g = A.ctx.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(0.12, now(), 0.05); g.gain.setTargetAtTime(0, now() + 1.6, 0.15); const s = A.loop(A.white, null); const f = A.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2200; f.Q.value = 0.6; s.connect(f).connect(g).connect(bus); s.stop(now() + 2.4); },
      lock() { if (!on()) return; A.tone(bus, now() + 0.6, 1300, 0.06, 0.06, 0.001, 1100); A.burst(bus, now() + 0.62, 2000, 4, 0.08, 0.04); },
      beep() { if (on()) A.tone(bus, now(), 2200, 0.04, 0.09, 0.002); },
      drip() { if (on()) { const f = 700 + Math.random() * 500; A.tone(bus, now(), f, 0.03, 0.05, 0.002, f * 1.7); } },
      spit() { if (on()) A.burst(bus, now(), 3000 + Math.random() * 2000, 4, 0.05, 0.02); },
      knock() { if (on()) { A.tone(bus, now(), 110, 0.25, 0.15, 0.002, 70); A.burst(bus, now(), 500, 2, 0.2, 0.08); } },
      sip() { if (on()) A.tone(bus, now(), 660, 0.02, 0.4, 0.05, 880); },
      stream(flow) { void flow; },
    };
  })();

  // ---------------- frame ----------------
  let time = 0, budget = 2.6e6;
  function resize(w, h) { R.resize(w, h, Math.min(1, Math.sqrt(budget / (w * h)))); }
  function frame(dt, now, dest, outgoing) {
    time += dt;
    if (!outgoing) step(dt);
    stepCamera(dt);
    updatePuckTex();
    buildDynamic(time);
    buildLiquid(time, cam.e);
    R.draw({
      vp: cam.vp, eye: cam.e, sun: SUN, sunCol: [4.2, 3.6, 2.9], sky: [0.62, 0.76, 1.0], room: [0.17, 0.155, 0.14], time, exposure: 0.8,
    }, dest, shell.w, shell.h);
    labels();
  }
  const SUN = (() => { const v = [-0.55, 0.62, -0.56], l = Math.hypot(...v); return v.map(x => x / l); })();

  function step(dt) {
    // pouring beans from the jar
    if (drag?.kind === 'jar' && performance.now() - drag.t > 250) st.pouring = true;
    st.pourT = clamp((st.pourT || 0) + (st.pouring ? dt * 3 : -dt * 3), 0, 1);
    if (st.pouring && st.pourT > 0.8 && st.beans.length < 260) {
      st.pourDebt += dt * 34;
      while (st.pourDebt > 1) { st.pourDebt -= 1; dropBean(0.05); }
    }
    // settle beans into a heap in the dosing cup
    st.beans.forEach((b, i) => {
      if (b.placed) return;
      const a = i * 2.39996, r = Math.sqrt(i / 240) * 0.024;
      b.x = DOSE_CUP[0] + Math.cos(a) * r; b.z = DOSE_CUP[2] + Math.sin(a) * r;
      b.y = DOSE_CUP[1] + 0.004 + (1 - r / 0.026) * Math.min(0.02, st.beans.length * 0.00012) + (i % 3) * 0.002;
      b.placed = true;
    });
    if (st.step === 'beans' && (st.pouring || st.drops.length)) refreshSoon();
    // grinding: a hold on the grinder that isn't a dial drag
    if (drag?.kind === 'grinder' && !drag.moved && performance.now() - drag.t > 200) st.grinding = true;
    if (st.grinding && st.hopper > 0) {
      const g = Math.min(st.hopper, dt * 1.6);
      st.hopper -= g;
      // a little stays in the chute until the bellows clear it
      const keep = Math.min(g * 0.04, Math.max(0, 0.25 - st.retained));
      st.retained += keep; st.grounds += g - keep;
      if (st.hopper <= 0.001) { st.hopper = 0; refresh(); }
    }
    if (st.puff > 0) st.puff = Math.max(0, st.puff - dt * 4);
    // tamping: force builds while held; the tamper clicks at its set force
    if (st.tampHold) {
      st.tamp = clamp(st.tamp + dt / 1.4, 0, 1);
      if (st.tamp >= 0.95 && !st.tampHold.clicked) { st.tampHold.clicked = true; sound.tampClick(); }
    }
    if (st.tampLift > 0 && !st.tampHold) st.tampLift = Math.max(0, st.tampLift - dt * 3);
    // the portafilter travelling to or from the group
    if (st.pfT < 1) { st.pfT = Math.min(1, st.pfT + dt / 1.1); if (st.pfT >= 1) refresh(); }
    if (st.flushing > 0) { st.flushing -= dt; if (Math.random() < dt * 60) st.drops.push({ x: GROUP[0] + (Math.random() - 0.5) * 0.04, y: GROUP[1] - 0.01, z: GROUP[2] + (Math.random() - 0.5) * 0.04, vy: -0.3, vx: 0, vz: 0, r: 0.0015, s: 0.0, hang: 0 }); }
    // the shot
    if (st.step === 'pull' && st.pfAt === 'group' && st.pfT >= 1 && st.tared) {
      const want = st.paddle > 0.04 ? Math.min(10, 0.4 + st.paddle * 9.6) : 0;
      if (!st.shot && want > 0) { startShot(); st.shotT = 0; refresh(); }
      if (st.shot) {
        const S = st.shot;
        if (!st.stopped) {
          st.shotT += dt;
          const n = Math.max(1, Math.round(dt * 60));
          for (let k = 0; k < n; k++) S.step(dt / n, want);
          if (want === 0 && S.t > 1) { st.stopped = true; refresh(); }
          if (Math.random() < dt * 4) refresh();
        } else {
          // after the paddle comes down, the puck drains a few last drops
          st.after += dt;
          S.step(dt, 0);
          if (st.after > 2 && st.after - dt <= 2) refresh();
        }
      }
    }
    stepDrops(dt);
    sound.step(dt);
  }
  let refreshT = 0;
  function refreshSoon() { const t = performance.now(); if (t - refreshT > 200) { refreshT = t; refresh(); } }

  // readouts drawn over the scene: the scales, the grind dial, the shot timer, jar labels
  function labels() {
    const c = shell.ctx, d = shell.dpr;
    c.save();
    c.textAlign = 'center'; c.textBaseline = 'middle';
    const readout = (p, text, size = 13, color = '#9fe6b4') => {
      const [x, y, w] = project(p);
      if (w <= 0) return;
      c.font = `600 ${size * d}px ui-monospace, Menlo, monospace`;
      c.fillStyle = 'rgba(8,10,9,.78)';
      const tw = c.measureText(text).width + 10 * d;
      c.fillRect(x - tw / 2, y - 10 * d, tw, 20 * d);
      c.fillStyle = color; c.fillText(text, x, y + 0.5 * d);
    };
    const s = st.step;
    if (s === 'beans' || s === 'grind') readout([DOSE_CUP[0], 0.016, DOSE_CUP[2] + 0.06], `${(s === 'beans' ? dose() : st.grounds).toFixed(1)} g`);
    if (s === 'grind') readout([GRINDER[0], 0.27, GRINDER[2] + 0.09], `grind ${st.setting}`, 12, '#f2e6d0');
    if (s === 'beans') {
      c.font = `${12 * d}px system-ui, sans-serif`;
      JARS.forEach((j, i) => {
        const [x, y, w] = project([JAR_POS[i][0], 0.0, JAR_POS[i][1] + 0.06]);
        if (w <= 0) return;
        c.fillStyle = i === st.jar ? 'rgba(255,248,236,.95)' : 'rgba(255,248,236,.6)';
        c.shadowColor = 'rgba(0,0,0,.6)'; c.shadowBlur = 4 * d;
        c.fillText(j.name, x, y + 12 * d);
        c.font = `${10.5 * d}px system-ui, sans-serif`;
        c.fillText(j.note, x, y + 27 * d);
        c.font = `${12 * d}px system-ui, sans-serif`;
      });
      c.shadowBlur = 0;
    }
    if (s === 'pull') {
      const S = st.shot;
      const g = S ? S.cup : 0;
      readout([CUP[0], 0.026, CUP[2] + 0.05], `${st.tared ? g.toFixed(1) : '—'} g  ${S ? st.shotT.toFixed(1) : '0.0'} s`, 12);
      if (S) readout([0.19, 0.335, -0.1], `${S.pressure.toFixed(1)} bar`, 11, '#f2e6d0');
    }
    if (s === 'prep' && st.tool === 'tamp' && st.tampHold) {
      const pf = portafilterAt();
      readout([pf.p[0], pf.p[1] + 0.06, pf.p[2]], st.tamp >= 0.95 ? 'click' : `${(st.tamp * 15).toFixed(0)} kg`, 12, '#f2e6d0');
    }
    if (s === 'prep' && st.bed && !st.tamped) {
      const u = unevenness(st.bed.m);
      const pf = portafilterAt();
      readout([pf.p[0], pf.p[1] - 0.005, pf.p[2] + BASKET_R + 0.025], u < 0.03 ? 'even' : u < 0.05 ? 'nearly even' : 'clumpy', 11, '#f2e6d0');
    }
    c.restore();
  }

  const scene = {
    id: 'espresso', title: 'Espresso',
    resize, frame,
    enter() { active = true; go(st.step); },
    leave() { active = false; drag = null; st.grinding = false; st.pouring = false; closePanel(); document.body.classList.remove('e-grab'); save(); },
    allowSwipe: () => !drag,
  };
  window.__espresso = { st, go, again, autoPrep, cam, R, sound };
  return scene;
}
