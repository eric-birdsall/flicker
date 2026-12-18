// Ink: a low desk by a paper screen while it rains. Grind ink, load a brush, paint on paper that
// drinks the ink the way real paper does, seal it and hang it on the wall.
import { createGpuPaper } from './gpu.js';
import { createBrush, BRUSHES, setMeanContact, UNITS_PER_ML } from './brush.js';
import { PAPERS, CELL_MM, SIM_DT, contact } from './paper.js';
import { createRenderer, MAT } from './render.js';
import { M4, Builder } from '../../core/mesh.js';

const SW = 480, SH = 680;                    // the sheet: 24 × 34 cm in 0.5 mm cells
const PX0 = -0.12, PZ0 = -0.17, PY = 0.0045; // its far-left corner on the felt (m)
const CELL = CELL_MM / 1000;
const STONE = { x0: 0.225, x1: 0.325, z0: -0.17, z1: -0.01, top: 0.024, well: -0.115 };  // well: z where the grinding face ends
const POT = [-0.27, -0.1], DISH = [-0.27, 0.065], SEALPOS = [-0.265, 0.19];
const KEY = 'flicker.ink.v2';
const DB = 'flicker-ink';

const CSS = `
  .i-bar { left: 0; right: 0; margin: 0 auto; width: fit-content; bottom: 14px; display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 4px; padding: 5px;
           max-width: calc(100vw - 90px); border-radius: 24px; background: rgb(30 26 22 / .45); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); z-index: 3; }
  .i-bar button { border: 0; background: none; color: #f4efe6; font: 13px system-ui, -apple-system, sans-serif; padding: 8px 11px; border-radius: 999px; cursor: pointer; text-shadow: 0 1px 3px #000; }
  .i-bar button[aria-pressed="true"] { background: rgb(255 250 240 / .2); }
  .i-bar .sep { width: 1px; height: 20px; background: rgb(255 255 255 / .18); margin: 0 2px; }
  .i-bar .chip { display: inline-flex; align-items: center; gap: 7px; font-size: 12px; padding: 0 8px; opacity: .9; }
  .i-bar .chip i { width: 22px; height: 14px; border-radius: 3px; border: 1px solid rgb(255 255 255 / .35); }
  #i-modes { left: 0; right: 0; margin: 0 auto; width: fit-content; top: 14px; display: flex; gap: 2px; padding: 4px; border-radius: 999px; background: rgb(30 26 22 / .35);
             backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); z-index: 3; }
  #i-modes button { border: 0; background: none; color: #f4efe6; font: 13px system-ui, sans-serif; padding: 7px 13px; border-radius: 999px; cursor: pointer; }
  #i-modes button[aria-current="true"] { background: rgb(255 250 240 / .2); }
  #i-hint { inset: auto 0 76px; text-align: center; font-size: 15px; pointer-events: none; transition: opacity .8s; z-index: 2; padding: 0 16px; }
  #i-press { left: 16px; bottom: 74px; font-size: 12px; opacity: .8; z-index: 2; pointer-events: none; }
  #i-set { right: 16px; top: 14px; width: 40px; height: 40px; display: grid; place-items: center; opacity: .85; z-index: 3; }
  #i-panel { right: 16px; top: 62px; width: 250px; padding: 14px; border-radius: 16px; background: rgb(30 26 22 / .78);
             backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); z-index: 3; display: grid; gap: 10px; font-size: 13px; }
  #i-panel[hidden], #i-card[hidden] { display: none; }
  #i-panel label { display: flex; gap: 8px; align-items: center; cursor: pointer; }
  #i-panel .row { display: flex; gap: 6px; flex-wrap: wrap; }
  #i-panel button { border: 0; border-radius: 999px; padding: 6px 11px; font: 12px system-ui, sans-serif; background: rgb(255 250 240 / .12); color: #f4efe6; cursor: pointer; }
  #i-panel button[aria-pressed="true"] { background: rgb(255 250 240 / .32); }
  #i-card { left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(330px, 86vw); padding: 20px; border-radius: 18px; background: rgb(248 244 236 / .95);
            color: #2a231c; text-shadow: none; z-index: 4; box-shadow: 0 20px 60px rgb(0 0 0 / .35); font-size: 14px; }
  #i-card h2 { margin: 0 0 6px; font: 600 19px/1.25 ui-serif, Georgia, serif; }
  #i-card p { margin: 0 0 14px; color: #5a4d40; }
  #i-card .papers { display: grid; gap: 8px; }
  #i-card button { border: 0; border-radius: 12px; padding: 10px 12px; text-align: left; font: 14px system-ui, sans-serif; background: rgb(60 45 30 / .08); color: #2a231c; cursor: pointer; }
  #i-card button b { display: block; font-weight: 600; } #i-card button span { color: #6d5f50; font-size: 12.5px; }
  #i-card .cancel { margin-top: 10px; background: none; text-align: center; width: 100%; color: #6d5f50; }
  body.i-paint #gl { cursor: none; }
  @media (max-width: 560px) {
    .i-bar { bottom: 74px; max-width: calc(100vw - 24px); }
    .i-bar button { padding: 7px 8px; font-size: 12px; }
    #i-modes { top: 66px; } #i-modes button { padding: 6px 9px; font-size: 12px; }
    #i-panel { top: 112px; }
    #i-hint { bottom: 168px; font-size: 14px; } #i-press { bottom: 150px; }
  }
`;
const HTML = `
  <nav id="i-modes" class="ui" aria-label="What to do">
    <button data-mode="paint">Paint</button><button data-mode="grind">Grind ink</button><button data-mode="seal">Seal</button><button data-mode="wall">Wall</button>
  </nav>
  <div id="i-hint" class="ui"></div>
  <div id="i-press" class="ui"></div>
  <div class="ui i-bar" id="i-bar"></div>
  <button id="i-set" class="ui btn" aria-label="Ink settings" aria-expanded="false">
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>
  </button>
  <div id="i-panel" class="ui" hidden>
    <label><input type="checkbox" id="i-side"> Side brush (hairs lie across the stroke; Q / E turn them)</label>
    <div>Paper for the next sheet</div>
    <div class="row" id="i-next"></div>
    <button id="i-fresh">Start a fresh sheet</button>
  </div>
  <div id="i-card" class="ui" role="dialog" hidden></div>
`;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const W3 = [1, 1, 1];

// a little IndexedDB store for paintings and the sheet in progress
function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('paintings', { keyPath: 'id' }); r.result.createObjectStore('sheet'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function dbDo(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => { const t = d.transaction(store, mode); const r = fn(t.objectStore(store)); t.oncomplete = () => res(r?.result); t.onerror = () => rej(t.error); });
}

export async function createInkScene(shell) {
  const { gl, canvas } = shell;
  shell.addStyle(CSS);
  const ui = document.createElement('div');
  ui.className = 'scene-ui'; ui.dataset.scene = 'ink'; ui.hidden = true; ui.innerHTML = HTML;
  shell.root.appendChild(ui);
  const $ = s => ui.querySelector(s);
  let active = false;
  const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } })();

  // ---------------- state ----------------
  const st = {
    mode: 'paint', kind: saved?.kind || 'half', nextKind: saved?.nextKind || saved?.kind || 'half',
    brushType: saved?.brush || 'mixed', side: !!saved?.side, base: saved?.base ?? 0.5,
    // the well of the inkstone, the grey dish and the water pot: water and carbon in paper units
    well: saved?.well || { water: 6.0 * UNITS_PER_ML, carbon: 6.0 * UNITS_PER_ML * 0.5 },
    dish: saved?.dish || { water: 1.5 * UNITS_PER_ML, carbon: 1.5 * UNITS_PER_ML * 0.07 },
    pot: saved?.pot || { water: 60 * UNITS_PER_ML, carbon: 0 },
    acc: 0, lastInk: -1e9, time: 0, rub: 0, dirty: false, lastSave: 0,
  };
  const brushes = { goat: createBrush('goat', 11), mixed: createBrush('mixed', 12), wolf: createBrush('wolf', 13) };
  if (saved?.loads) for (const k in brushes) (saved.loads[k] || []).forEach((v, i) => { const g = brushes[k].groups[i]; if (g) { g.W = v[0]; g.I = v[1]; } });
  else brushes.mixed.dip(st.well, 1);
  const brush = () => brushes[st.brushType];

  // ---------------- the sheet ----------------
  let sheet = createGpuPaper(gl, SW, SH, { kind: st.kind, seed: (Math.random() * 1e6) | 0 });
  const R = createRenderer(gl, { view: sheet.tex, W: SW, H: SH });
  const sealCanvas = document.createElement('canvas'); sealCanvas.width = SW; sealCanvas.height = SH;
  const sealCtx = sealCanvas.getContext('2d');
  function meanContactTable() {
    // the brush needs the average contact over this sheet's fibres, since the GPU reports nothing back
    const h = sheet.fibres.h, t = [];
    for (let k = 0; k <= 20; k++) { let s = 0; for (let o = 0; o < h.length; o += 37) s += contact(h[o], k / 20); t.push(s / Math.ceil(h.length / 37)); }
    setMeanContact(t);
  }
  meanContactTable();
  R.setSeal(sealCanvas);

  async function newSheet(kind, fixed = null, sealImg = null) {
    sheet.free();
    st.kind = kind;
    sheet = createGpuPaper(gl, SW, SH, { kind, seed: (Math.random() * 1e6) | 0 });
    if (fixed) sheet.clear(fixed);
    R.setView(sheet.tex);
    meanContactTable();
    sealCtx.clearRect(0, 0, SW, SH);
    if (sealImg) sealCtx.drawImage(sealImg, 0, 0);
    R.setSeal(sealCanvas);
    st.lastInk = st.time; st.dirty = true;
    sheet.step(1); sheet.view();
    save();
  }
  // restore the sheet in progress and the hung paintings
  (async () => {
    try {
      const cur = await dbDo('sheet', 'readonly', s => s.get('current'));
      if (cur && cur.w === SW && cur.h === SH) {
        const fixed = new Float32Array(SW * SH * 4);
        const pf = new Float32Array(cur.pf);
        for (let o = 0; o < SW * SH; o++) fixed[o * 4] = pf[o];
        const img = cur.seal ? await createImageBitmap(cur.seal) : null;
        await newSheet(cur.kind, fixed, img);
      } else { sheet.step(1); sheet.view(); }
      await loadGallery();
    } catch (e) { console.warn('ink: could not restore', e); sheet.step(1); sheet.view(); }
  })();

  // ---------------- the room and the desk ----------------
  function lathe(B, prof, c, col, m, seg = 28) {
    for (let k = 0; k < prof.length - 1; k++) {
      const [r0, y0] = prof[k], [r1, y1] = prof[k + 1];
      const dr = r1 - r0, dy = y1 - y0, l = Math.hypot(dr, dy) || 1, nr = dy / l, ny = -dr / l;
      for (let s = 0; s < seg; s++) {
        const a0 = s / seg * Math.PI * 2, a1 = (s + 1) / seg * Math.PI * 2;
        const v = (r, y, a, u) => B.v([c[0] + Math.cos(a) * r, c[1] + y, c[2] + Math.sin(a) * r], [Math.cos(a) * nr, ny, Math.sin(a) * nr], col, m, u, y * 20);
        v(r0, y0, a0, s / seg); v(r1, y1, a0, s / seg); v(r1, y1, a1, (s + 1) / seg);
        v(r0, y0, a0, s / seg); v(r1, y1, a1, (s + 1) / seg); v(r0, y0, a1, (s + 1) / seg);
      }
    }
  }
  const box = (B, x0, y0, z0, x1, y1, z1, col, m) => B.box([(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2], [1, 0, 0], [0, 1, 0], [0, 0, 1], col, m);
  const GAL = [[-0.42, 0.62], [0, 0.62], [0.42, 0.62]];    // hung paintings: x, centre height
  const GAL_W = 0.2, GAL_H = 0.2 * SH / SW;
  function buildStatic() {
    const B = Builder();
    box(B, -0.8, -0.03, -0.42, 0.8, 0, 0.36, W3, MAT.desk);          // desk top
    for (const [x, z] of [[-0.74, -0.37], [0.74, -0.37], [-0.74, 0.31], [0.74, 0.31]]) box(B, x - 0.025, -0.34, z - 0.025, x + 0.025, -0.03, z + 0.025, W3, MAT.darkwood);
    B.quad([-3, -0.34, 1.5], [3, -0.34, 1.5], [3, -0.34, -0.6], [-3, -0.34, -0.6], [0.45, 0.42, 0.33], MAT.desk);   // floor
    B.quad([-3, -0.34, -0.6], [3, -0.34, -0.6], [3, 2, -0.6], [-3, 2, -0.6], W3, MAT.wall);                       // back wall
    // the paper screen to the left: glowing panels in a wooden lattice
    B.quad([-1.0, -0.34, 1.2], [-1.0, -0.34, -0.6], [-1.0, 1.6, -0.6], [-1.0, 1.6, 1.2], W3, MAT.screen);
    for (const z of [-0.6, -0.15, 0.3, 0.75, 1.2]) box(B, -1.0, -0.34, z - 0.02, -0.97, 1.6, z + 0.02, W3, MAT.lattice);
    box(B, -1.0, -0.34, -0.6, -0.95, -0.28, 1.2, W3, MAT.lattice);
    // felt, and the paper weights at the sheet's top and bottom edges
    box(B, -0.16, 0, -0.215, 0.16, 0.004, 0.215, W3, MAT.felt);
    for (const z of [PZ0 + 0.004, PZ0 + SH * CELL - 0.004]) box(B, -0.1, 0.0045, z - 0.007, 0.1, 0.017, z + 0.007, W3, MAT.stone);
    // the inkstone: a slate slab with a grinding face and a deep well at the far end
    const S = STONE;
    box(B, S.x0, 0, S.z0, S.x1, S.top - 0.006, S.z1, W3, MAT.stone);
    box(B, S.x0, S.top - 0.006, S.z0, S.x0 + 0.008, S.top, S.z1, W3, MAT.stone);
    box(B, S.x1 - 0.008, S.top - 0.006, S.z0, S.x1, S.top, S.z1, W3, MAT.stone);
    box(B, S.x0, S.top - 0.006, S.z0, S.x1, S.top, S.z0 + 0.008, W3, MAT.stone);
    box(B, S.x0, S.top - 0.006, S.z1 - 0.008, S.x1, S.top, S.z1, W3, MAT.stone);
    box(B, S.x0 + 0.008, S.top - 0.006, S.well - 0.004, S.x1 - 0.008, S.top - 0.004, S.well + 0.004, W3, MAT.stone);  // the lip between face and well
    // the water pot and the grey dish: celadon glaze
    const cel = [0.62, 0.7, 0.62], white = [0.9, 0.89, 0.85];
    lathe(B, [[0, 0.002], [0.04, 0.0], [0.055, 0.02], [0.058, 0.05], [0.054, 0.052], [0.05, 0.022], [0.035, 0.006], [0, 0.006]], [POT[0], 0, POT[1]], cel, MAT.ceramic, 36);
    lathe(B, [[0, 0.002], [0.035, 0.0], [0.05, 0.008], [0.052, 0.014], [0.049, 0.014], [0.045, 0.008], [0.03, 0.005], [0, 0.005]], [DISH[0], 0, DISH[1]], white, MAT.ceramic, 36);
    // the brush rest: a little dark-wood ridge
    box(B, 0.21, 0, 0.115, 0.43, 0.008, 0.135, W3, MAT.darkwood);
    for (const x of [0.25, 0.32, 0.39]) box(B, x - 0.006, 0.008, 0.115, x + 0.006, 0.02, 0.135, W3, MAT.darkwood);
    // the water dropper: a small celadon peach with a spout
    lathe(B, [[0, 0], [0.018, 0.002], [0.024, 0.014], [0.02, 0.026], [0.008, 0.033], [0, 0.034]], [0.37, 0, 0.02], cel, MAT.ceramic, 24);
    B.cyl([0.37, 0.016, 0.032], [0.37, 0.022, 0.048], 0.004, 0.003, cel, MAT.ceramic, 10);
    // the seal and its tin of paste
    box(B, SEALPOS[0] - 0.012, 0, SEALPOS[1] - 0.012, SEALPOS[0] + 0.012, 0.05, SEALPOS[1] + 0.012, W3, MAT.soapstone);
    lathe(B, [[0, 0], [0.03, 0], [0.03, 0.018], [0, 0.018]], [SEALPOS[0] + 0.06, 0, SEALPOS[1]], W3, MAT.ceramic, 28);
    lathe(B, [[0, 0.0185], [0.027, 0.0185]], [SEALPOS[0] + 0.06, 0, SEALPOS[1]], W3, MAT.paste, 28);
    // hung paintings: a silk mounting, then the painting
    for (let i = 0; i < 3; i++) {
      const [x, y] = GAL[i], z = -0.598, mw = GAL_W / 2 + 0.03, mh = GAL_H / 2 + 0.06;
      B.quad([x - mw, y - mh, z], [x + mw, y - mh, z], [x + mw, y + mh, z], [x - mw, y + mh, z], [0.36, 0.4, 0.36], MAT.mount);
      box(B, x - mw - 0.01, y + mh - 0.008, z, x + mw + 0.01, y + mh + 0.006, z + 0.012, W3, MAT.darkwood);
      box(B, x - mw - 0.012, y - mh - 0.01, z, x + mw + 0.012, y - mh + 0.004, z + 0.016, W3, MAT.darkwood);
      const w = GAL_W / 2, h = GAL_H / 2, zz = z + 0.001;
      B.tri([x - w, y + h, zz], [x - w, y - h, zz], [x + w, y - h, zz], W3, MAT.gal0 + i, [0, 0], [0, 1], [1, 1], [0, 0, 1]);
      B.tri([x - w, y + h, zz], [x + w, y - h, zz], [x + w, y + h, zz], W3, MAT.gal0 + i, [0, 0], [1, 1], [1, 0], [0, 0, 1]);
    }
    // the sheet: its uv runs with the model's cells (u along x, v along z, far edge v = 0)
    const x1 = PX0 + SW * CELL, z1 = PZ0 + SH * CELL;
    B.tri([PX0, PY, PZ0], [PX0, PY, z1], [x1, PY, z1], W3, MAT.paper, [0, 0], [0, 1], [1, 1], [0, 1, 0]);
    B.tri([PX0, PY, PZ0], [x1, PY, z1], [x1, PY, PZ0], W3, MAT.paper, [0, 0], [1, 1], [1, 0], [0, 1, 0]);
    R.setStatic(B.f32());
  }
  buildStatic();

  // ---------------- camera ----------------
  const tanH = Math.tan(19 * Math.PI / 180);
  function view(mode, aspect) {
    if (mode === 'grind') return { eye: [0.29, 0.3, 0.12], at: [0.275, 0.0, -0.08] };
    if (mode === 'wall') { const d = Math.max(0.95, 1.4 / aspect) / (2 * tanH); return { eye: [0, 0.55, -0.6 + d], at: [0, 0.58, -0.6] }; }
    // paint and seal: the sheet fills the view, whatever the screen's shape
    const d = Math.max(0.46 / (2 * tanH), 0.3 / (2 * tanH * aspect));
    return { eye: [0, d * 0.97, 0.012 + d * 0.24], at: [0, 0, 0.012] };
  }
  const cam = { eye: [0, 0.6, 0.15], at: [0, 0, 0], vp: null, inv: null };
  function stepCamera(dt) {
    const aspect = shell.w / shell.h, v = view(st.mode, aspect), k = 1 - Math.exp(-dt * 2.6);
    for (let i = 0; i < 3; i++) { cam.eye[i] += (v.eye[i] - cam.eye[i]) * k; cam.at[i] += (v.at[i] - cam.at[i]) * k; }
    cam.vp = M4.mul(M4.perspective(38 * Math.PI / 180, aspect, 0.01, 10), M4.lookAt(cam.eye, cam.at));
    cam.inv = M4.invert(cam.vp);
  }
  // a screen point (device px) to where it meets the plane y = h
  function toPlane(px, py, h) {
    const nx = px / shell.w * 2 - 1, ny = 1 - py / shell.h * 2, m = cam.inv;
    if (!m) return [1e3, h, 1e3];     // before the first frame: nowhere
    const un = (x, y, z) => { const w = m[3] * x + m[7] * y + m[11] * z + m[15]; return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, (m[2] * x + m[6] * y + m[10] * z + m[14]) / w]; };
    const a = un(nx, ny, -1), b = un(nx, ny, 1);
    const t = (h - a[1]) / (b[1] - a[1]);
    return [a[0] + (b[0] - a[0]) * t, h, a[2] + (b[2] - a[2]) * t];
  }
  const toCell = p => [(p[0] - PX0) / CELL, (p[2] - PZ0) / CELL];
  const onSheet = c => c[0] > -4 && c[1] > -4 && c[0] < SW + 4 && c[1] < SH + 4;

  // ---------------- the brush in the hand, and the ones on the rest ----------------
  const hairCol = t => t === 'wolf' ? [0.5, 0.33, 0.18] : t === 'goat' ? [0.86, 0.83, 0.74] : [0.7, 0.6, 0.45];
  // along the tuft (0 ferrule .. 1 tip): how wet and how inky the hairs are
  function loadAlong(b, u) {
    let W = 0, I = 0, C = 0;
    for (const g of b.groups) { const wgt = Math.max(0, 1 - Math.abs((1 - g.u) - u) * 5); W += g.W / g.cap * wgt; I += g.I * wgt; C += g.W * wgt; }
    const sumW = b.groups.reduce((s, g) => s + Math.max(0, 1 - Math.abs((1 - g.u) - u) * 5), 0);
    return [W / Math.max(1e-6, sumW), C > 1e-6 ? I / C : 0];
  }
  // a tuft along a curve of centres with radii, then a bamboo handle from its top
  function drawBrush(B, b, path, radii, up) {
    const base = hairCol(b.type);
    for (let k = 0; k < path.length - 1; k++) {
      const u0 = k / (path.length - 1), u1 = (k + 1) / (path.length - 1);
      const [w0, c0] = loadAlong(b, u0), [w1, c1] = loadAlong(b, u1);
      const col = (w, c) => { const ink = 1 - Math.exp(-c * 3); const dark = base.map(v => v * (1 - 0.35 * w)); return dark.map(v => lerp(v, 0.025, ink)); };
      B.cyl(path[k], path[k + 1], radii[k], radii[k + 1], col(w0, c0), MAT.hair, 12, k === 0);
      void col(w1, c1);
    }
    const top = path[0];
    const ferTop = [top[0] + up[0] * 0.012, top[1] + up[1] * 0.012, top[2] + up[2] * 0.012];
    B.cyl(top, ferTop, radii[0] * 1.05, radii[0] * 1.05, W3, MAT.ferrule, 14);
    const L = b.T.length > 25 ? 0.2 : 0.18;
    B.cyl(ferTop, [ferTop[0] + up[0] * L, ferTop[1] + up[1] * L, ferTop[2] + up[2] * L], radii[0] * 0.95, radii[0] * 0.8, W3, MAT.bamboo, 14);
  }
  function tuftRadius(b, u) { const R0 = b.T.belly / 1000 / 2 * 0.62; return R0 * Math.pow(Math.max(0, 1 - u), 0.75) * (1 + 0.45 * Math.sin(Math.PI * u * 0.9)) + 0.0003; }
  // resting on the rest, tip out over the edge toward the paper
  function restingBrush(B, b, i) {
    const z = 0.125, y = 0.026, x = 0.25 + i * 0.07, L = b.T.length / 1000;
    const dir = [-0.97, -0.08, 0.22];
    const path = [], radii = [];
    for (let k = 0; k <= 8; k++) { const u = k / 8; path.push([x - 0.06 + dir[0] * L * u, y + dir[1] * L * u, z - 0.06 * 0 + dir[2] * L * u + 0.03]); radii.push(tuftRadius(b, u)); }
    // handle back over the rest
    drawBrush(B, b, path, radii, [0.97, 0.06, -0.22]);
  }
  // in the hand: hairs from the ferrule down to the paper, then lying back along it to the tip
  const hand = { p: null, down: false, press: 0, hover: false };
  function handBrush(B, b) {
    if (!hand.p) return;
    const L = b.T.length / 1000, p = b.pressure;
    const [hx, , hz] = hand.p;
    const laid = L * p;                                    // length lying on the paper
    const lift = hand.down ? 0 : 0.006;
    const ferY = PY + lift + Math.max(0.004, L - laid) * 0.95 + 0.002;
    // the hairs trail opposite the stroke (with the slant turning them)
    const ca = Math.cos(b.slant), sa = Math.sin(b.slant);
    const dx = b.dir[0] * ca - b.dir[1] * sa, dz = b.dir[0] * sa + b.dir[1] * ca;
    const F = [hx - dx * laid * 0.15, ferY, hz - dz * laid * 0.15];
    const H = [hx, PY + lift + 0.0004, hz];
    const T = [hx + dx * laid, PY + lift + 0.0004, hz + dz * laid];
    const path = [], radii = [];
    const n = 10;
    for (let k = 0; k <= n; k++) {
      const u = k / n;
      // quadratic from F through the belly H to the tip T
      const a = (1 - u) * (1 - u), bq = 2 * (1 - u) * u, c = u * u;
      let P = [a * F[0] + bq * H[0] + c * T[0], a * F[1] + bq * H[1] + c * T[1], a * F[2] + bq * H[2] + c * T[2]];
      if (laid < 0.001) P = [lerp(F[0], hx, u), lerp(ferY, PY + lift + 0.0004, u), lerp(F[2], hz, u)];
      P[1] = Math.max(P[1], PY + 0.0004);
      path.push(P);
      // pressing spreads the belly a little wider than it stands round
      radii.push(tuftRadius(b, u) * (1 + 0.5 * p * Math.sin(Math.PI * u)));
    }
    drawBrush(B, b, path, radii, [0.06, 0.97, 0.24].map(v => v / Math.hypot(0.06, 0.97, 0.24)));
  }
  // the ink stick: in the hand on the grinding face while grinding, else lying by the stone
  function inkStick(B) {
    const len = 0.055, wid = 0.018, thk = 0.008;
    if (st.mode === 'grind' && hand.p) {
      const [x, , z] = hand.p;
      const c = [x, STONE.top - 0.006 + len / 2, z];
      const tilt = 0.18;
      B.box(c, [wid / 2, len / 2, thk / 2], [1, 0, 0], [0, Math.cos(tilt), -Math.sin(tilt)], [0, Math.sin(tilt), Math.cos(tilt)], [0.08, 0.08, 0.09], MAT.stone);
    } else {
      B.box([0.36, thk / 2, -0.1], [thk / 2, thk / 2, len / 2], [1, 0, 0], [0, 1, 0], [0, 0, 1], [0.08, 0.08, 0.09], MAT.stone);
    }
  }
  // liquids: the ink in the well and on the grinding face, the grey dish, the water pot
  // thin ink over dark slate is a dark wet grey; thick ink is black
  const inkColour = c => { const k = 1 - Math.exp(-c * 3.2); return [lerp(0.075, 0.012, k), lerp(0.08, 0.013, k), lerp(0.088, 0.017, k)]; };
  function liquids(B) {
    const S = STONE, c = st.well.water > 0 ? st.well.carbon / st.well.water : 0;
    const ml = st.well.water / UNITS_PER_ML, depth = 0.014, area = (S.x1 - S.x0 - 0.016) * (S.well - S.z0 - 0.012);
    const lvl = S.top - 0.006 - depth + Math.min(depth, ml * 1e-6 / area);
    // the well is a pit: its floor is the stone, its surface the ink
    box(B, S.x0 + 0.008, S.top - 0.006 - depth, S.z0 + 0.008, S.x1 - 0.008, S.top - 0.006 - depth + 0.001, S.well - 0.004, W3, MAT.stone);
    if (ml > 0.02) box(B, S.x0 + 0.0081, lvl - 0.0005, S.z0 + 0.0081, S.x1 - 0.0081, lvl, S.well - 0.0041, inkColour(c), MAT.ink);
    // a film of ink on the grinding face, darker the more you've ground
    const film = clamp(st.rub / 0.4, 0, 1);
    box(B, S.x0 + 0.008, S.top - 0.006, S.well + 0.004, S.x1 - 0.008, S.top - 0.0058, S.z1 - 0.008, inkColour(c * (0.3 + 0.7 * film)), MAT.ink);
    const dc = st.dish.water > 0 ? st.dish.carbon / st.dish.water : 0;
    lathe(B, [[0, 0.0075], [0.043, 0.0075]], [DISH[0], 0, DISH[1]], inkColour(dc).map((v, i) => lerp([0.6, 0.62, 0.6][i], v, 1 - Math.exp(-dc * 6))), MAT.water, 32);
    const pc = st.pot.water > 0 ? st.pot.carbon / st.pot.water : 0;
    lathe(B, [[0, 0.042], [0.052, 0.042]], [POT[0], 0, POT[1]], [0.42, 0.48, 0.44].map((v, i) => lerp(v, inkColour(pc)[i], 1 - Math.exp(-pc * 40))), MAT.water, 32);
  }
  // the seal hovering over the sheet while placing it
  function sealCursor(B) {
    if (st.mode !== 'seal' || !hand.p) return;
    const [x, , z] = hand.p, s = 0.012, y = PY + 0.01;
    box(B, x - s, y, z - s, x + s, y + 0.05, z + s, W3, MAT.soapstone);
    box(B, x - s, y - 0.0015, z - s, x + s, y, z + s, W3, MAT.paste);
  }
  function buildDynamic() {
    const B = Builder();
    const types = ['goat', 'mixed', 'wolf'];
    types.forEach((t, i) => { if (t !== st.brushType || st.mode !== 'paint' || !hand.p) restingBrush(B, brushes[t], i); });
    if (st.mode === 'paint') handBrush(B, brush());
    inkStick(B); liquids(B); sealCursor(B);
    R.setDynamic(B.f32());
  }

  // ---------------- input ----------------
  const pos = e => [e.clientX * shell.dpr, e.clientY * shell.dpr];
  let ptr = null;      // the pointer while pressed: { id, type, x, y, pressure, t, still }
  let lastType = 'mouse';
  canvas.addEventListener('pointermove', e => {
    if (!active) return;
    lastType = e.pointerType;
    const [x, y] = pos(e);
    if (st.mode === 'grind') {
      const p = toPlane(x, y, STONE.top);
      const onFace = p[0] > STONE.x0 + 0.012 && p[0] < STONE.x1 - 0.012 && p[2] > STONE.well + 0.012 && p[2] < STONE.z1 - 0.012;
      hand.p = [clamp(p[0], STONE.x0 + 0.014, STONE.x1 - 0.014), p[1], clamp(p[2], STONE.well + 0.014, STONE.z1 - 0.014)];
      if (ptr && onFace && ptr.last) {
        const d = Math.hypot(hand.p[0] - ptr.last[0], hand.p[2] - ptr.last[2]);
        grind(d);
      }
      if (ptr) ptr.last = hand.p.slice();
    } else {
      hand.p = toPlane(x, y, PY);
    }
    if (ptr && ptr.id === e.pointerId) {
      ptr.x = x; ptr.y = y;
      if (e.pointerType === 'pen' && e.pressure > 0) ptr.pressure = e.pressure;
    }
  });
  canvas.addEventListener('pointerdown', e => {
    if (!active || e.button > 0) return;
    closePanel();
    if (!card.hidden) return;
    const [x, y] = pos(e);
    lastType = e.pointerType;
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    ptr = { id: e.pointerId, type: e.pointerType, x, y, pressure: e.pointerType === 'pen' ? e.pressure : null, t: 0, still: 0, last: null };
    if (st.mode === 'paint') {
      hand.p = toPlane(x, y, PY);
      // tapping a dish or the stone loads the brush, as the buttons do
      const p = hand.p, near = (q, r) => Math.hypot(p[0] - q[0], p[2] - q[1]) < r;
      if (near(POT, 0.06)) { load('water'); ptr = null; return; }
      if (near(DISH, 0.055)) { load('grey'); ptr = null; return; }
      if (p[0] > STONE.x0 && p[0] < STONE.x1 && p[2] > STONE.z0 && p[2] < STONE.z1) { load(p[2] < STONE.well ? 'ink' : 'tip'); ptr = null; return; }
      ['goat', 'mixed', 'wolf'].forEach((t, i) => { if (near([0.25 + i * 0.07 - 0.08, 0.15], 0.035)) { pick(t); ptr = null; } });
      if (!ptr) return;
      hand.down = true;
      brush().lift();
    } else if (st.mode === 'seal') {
      const c = toCell(toPlane(x, y, PY));
      if (onSheet(c)) stampSeal(c[0], c[1]);
      ptr = null;
    } else if (st.mode === 'grind') {
      const p = toPlane(x, y, STONE.top);
      if (p[0] > 0.34 && p[0] < 0.4 && p[2] > -0.01 && p[2] < 0.05) { addWater(); ptr = null; return; }
      ptr.last = null;
    }
  });
  const up = e => {
    if (!ptr || (e && e.pointerId !== ptr.id)) return;
    ptr = null; hand.down = false;
    brush().lift();
    if (e && e.pointerType !== 'mouse') hand.p = null;
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', e => { if (!ptr && e.pointerType === 'mouse') hand.p = null; });
  canvas.addEventListener('wheel', e => {
    if (!active || st.mode !== 'paint') return;
    e.preventDefault();
    st.base = clamp(st.base - e.deltaY * 0.0015, 0.1, 1);
    showPressure();
  }, { passive: false });
  addEventListener('keydown', e => {
    if (!active || e.repeat && !'qe'.includes(e.key)) return;
    if (e.key === 'q' || e.key === 'Q') brush().slant -= 0.2;
    if (e.key === 'e' || e.key === 'E') brush().slant += 0.2;
    if (e.key === 'ArrowUp') { st.base = clamp(st.base + 0.1, 0.1, 1); showPressure(); }
    if (e.key === 'ArrowDown') { st.base = clamp(st.base - 0.1, 0.1, 1); showPressure(); }
  });
  let pressT = 0;
  function showPressure() {
    const n = Math.round(st.base * 5);
    $('#i-press').textContent = `Pressure ${'●'.repeat(n)}${'○'.repeat(5 - n)}   (scroll or ↑ ↓)`;
    $('#i-press').style.opacity = 0.85; pressT = 2.5;
  }

  // how hard the brush presses: a pen says so. Otherwise holding still presses the belly down,
  // and as the stroke travels the hand lifts gradually, faster when moving fast: press, hold and
  // sweep paints a leaf that swells and tapers to a point
  function pressure(dt, speed) {
    if (ptr.pressure !== null && ptr.type === 'pen') return clamp(ptr.pressure * 1.15, 0, 1);
    ptr.t += dt;
    ptr.extra = ptr.extra || 0;
    if (speed < 15) ptr.extra = Math.min(1, ptr.extra + dt / 0.6);
    else ptr.extra *= Math.exp(-speed * dt / 45);           // lifts over a few cm of travel
    const settle = ss(0, 0.15, ptr.t);
    const fast = 1 - 0.35 * ss(80, 500, speed);
    const p = st.base * (0.55 + 0.45 * fast) + (1 - st.base) * 0.85 * ptr.extra;
    return clamp(p * settle, 0, 1);
  }

  // ---------------- doing things ----------------
  function pick(t) { st.brushType = t; brush().slant = st.side ? Math.PI / 2 : 0; refresh(); save(); sound.clack(); }
  function load(what) {
    const b = brush();
    if (what === 'water') { const out = b.blot(0); st.pot.water += out.water; st.pot.carbon += out.carbon; b.dip(st.pot, 1); sound.dip(0.9); }
    if (what === 'ink') { b.dip(st.well, 1); sound.dip(0.5); }
    if (what === 'tip') { b.dip(st.well, 0.35); sound.dip(0.3); }
    if (what === 'grey') { b.dip(st.dish, 1); sound.dip(0.5); }
    if (what === 'blot') { const out = b.blot(0.5); st.dish.water += out.water * 0.3; st.dish.carbon += out.carbon * 0.3; sound.blot(); }
    flash(`${{ water: 'Rinsed and loaded with clean water', ink: 'Loaded with ink', tip: 'Tip dipped in ink', grey: 'Loaded with grey from the dish', blot: 'Blotted on the dish rim' }[what]}.`);
    save();
  }
  // a rub of the stick on the stone: soot and glue go into the film on the face, and the film
  // washes down into the well
  function grind(dist) {
    if (dist <= 0 || dist > 0.03) return;
    st.rub += dist;
    const c = st.well.carbon / Math.max(1, st.well.water);
    // thick ink takes up less: the film is already loaded
    st.well.carbon += dist * 15000 * Math.max(0.15, 1 - c / 1.4);
    st.rubSpeed = (st.rubSpeed || 0) + dist;
    st.dirty = true;
  }
  function addWater() {
    st.well.water += 0.5 * UNITS_PER_ML;
    sound.drip(); flash('A few drops of water into the well.');
    save();
  }
  function stampSeal(cx, cy) {
    // a square seal 22 mm across, its paste printing unevenly into the paper's texture
    const size = 22 / CELL_MM, x0 = Math.round(cx - size / 2), y0 = Math.round(cy - size / 2);
    const img = sealCtx.getImageData(0, 0, SW, SH), d = img.data, h = sheet.fibres.h;
    const mark = sealMark();
    const press = 0.75 + Math.random() * 0.2;
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const x = x0 + i, y = y0 + j;
      if (x < 0 || y < 0 || x >= SW || y >= SH) continue;
      if (!mark(i / size, j / size)) continue;
      const o = x + y * SW, k = contact(h[o], press) * (0.85 + 0.15 * Math.random());
      const a = Math.min(1, d[o * 4 + 3] / 255 + k);
      d[o * 4] = 168; d[o * 4 + 1] = 28; d[o * 4 + 2] = 22; d[o * 4 + 3] = a * 255;
    }
    sealCtx.putImageData(img, 0, 0);
    R.setSeal(sealCanvas);
    st.dirty = true; sound.seal();
    setMode('paint');
  }
  // the seal's carving: a border, three hills and a moon (an abstract mark, no characters);
  // carved lines print white, the rest red
  function sealMark() {
    return (u, v) => {
      const b = 0.07;
      if (u < b || v < b || u > 1 - b || v > 1 - b) return true;          // the border prints
      if (u < b + 0.05 || v < b + 0.05 || u > 0.95 - b || v > 0.95 - b) return false;
      const hill = (cx, w, hgt) => v > 0.86 - hgt * Math.max(0, 1 - Math.abs(u - cx) / w);
      const inHills = hill(0.32, 0.25, 0.42) || hill(0.62, 0.3, 0.55) || hill(0.86, 0.2, 0.3);
      const moon = Math.hypot(u - 0.3, v - 0.3) < 0.11 && Math.hypot(u - 0.34, v - 0.27) > 0.1;
      const ground = Math.abs(v - 0.86) < 0.025;
      return !(inHills && !(v > 0.84)) && !moon && !ground ? true : false;
    };
  }

  // ---------------- hanging and the gallery ----------------
  // the painting as an image: the ink on the paper's colour, with the seal on top
  async function composite() {
    sheet.view();
    const px = sheet.readView();
    const c = document.createElement('canvas'); c.width = SW; c.height = SH;
    const x = c.getContext('2d'), img = x.createImageData(SW, SH), d = img.data;
    const seal = sealCtx.getImageData(0, 0, SW, SH).data;
    for (let o = 0; o < SW * SH; o++) {
      const ink = px[o * 4] / 255, h = px[o * 4 + 3] / 255;
      const p = [0.93, 0.91, 0.86].map(v => v * (0.93 + 0.09 * h));
      const col = p.map((v, k) => lerp(v, [0.03, 0.033, 0.042][k], ink * 0.93));
      const a = seal[o * 4 + 3] / 255;
      const out = col.map((v, k) => lerp(v, seal[o * 4 + k] / 255, a));
      // gamma, so the image looks as the sheet did
      d[o * 4] = Math.pow(out[0], 1 / 2.2) * 255; d[o * 4 + 1] = Math.pow(out[1], 1 / 2.2) * 255; d[o * 4 + 2] = Math.pow(out[2], 1 / 2.2) * 255; d[o * 4 + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    return c;
  }
  async function loadGallery() {
    const all = (await dbDo('paintings', 'readonly', s => s.getAll())) || [];
    all.sort((a, b) => b.id - a.id);
    for (let i = 0; i < 3; i++) {
      const p = all[i];
      if (!p) continue;
      const bmp = await createImageBitmap(p.blob);
      // the gallery samples linear colour: undo the image's gamma
      const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
      const x = c.getContext('2d'); x.drawImage(bmp, 0, 0);
      const img = x.getImageData(0, 0, c.width, c.height), d = img.data;
      for (let k = 0; k < d.length; k += 4) for (let q = 0; q < 3; q++) d[k + q] = Math.pow(d[k + q] / 255, 2.2) * 255;
      x.putImageData(img, 0, 0);
      R.setGallery([1, 0, 2][i], c);
    }
  }
  async function hang() {
    const c = await composite();
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    await dbDo('paintings', 'readwrite', s => s.put({ id: Date.now(), kind: st.kind, blob }));
    await loadGallery();
    sound.rustle();
    setMode('wall');
    choosePaper(true);
  }

  // saving the sheet in progress: its carbon (all of it, as if dry) and the seal
  async function saveSheet() {
    try {
      const { st: s, fx } = sheet.read();
      const pf = new Float32Array(SW * SH);
      for (let o = 0; o < SW * SH; o++) pf[o] = fx[o * 4] + s[o * 4 + 2] + s[o * 4 + 3];
      const seal = await new Promise(r => sealCanvas.toBlob(r, 'image/png'));
      await dbDo('sheet', 'readwrite', x => x.put({ w: SW, h: SH, kind: st.kind, pf: pf.buffer, seal }, 'current'));
    } catch (e) { console.warn('ink: could not save the sheet', e); }
  }
  function save() {
    try {
      const loads = {};
      for (const k in brushes) loads[k] = brushes[k].groups.map(g => [Math.round(g.W), Math.round(g.I)]);
      localStorage.setItem(KEY, JSON.stringify({ kind: st.kind, nextKind: st.nextKind, brush: st.brushType, side: st.side, base: st.base, well: st.well, dish: st.dish, pot: st.pot, loads }));
    } catch {}
  }

  // ---------------- UI ----------------
  const bar = $('#i-bar'), hintEl = $('#i-hint'), card = $('#i-card'), panel = $('#i-panel'), setBtn = $('#i-set');
  let hintText = '', flashT = 0;
  function hint(t) { if (t !== hintText) { hintText = t; hintEl.textContent = t; } }
  function flash(t) { hint(t); flashT = 2.2; }
  function buttons(list) {
    bar.innerHTML = '';
    for (const b of list) {
      if (b === '|') { const s = document.createElement('span'); s.className = 'sep'; bar.appendChild(s); continue; }
      if (b.chip) { const s = document.createElement('span'); s.className = 'chip'; s.innerHTML = b.chip; bar.appendChild(s); continue; }
      const el = document.createElement('button');
      el.textContent = b.label;
      if (b.pressed !== undefined) el.setAttribute('aria-pressed', b.pressed);
      if (b.title) el.title = b.title;
      el.addEventListener('click', e => { e.stopPropagation(); shell.audio.start(); b.on(); });
      bar.appendChild(el);
    }
  }
  function tone() {
    const c = st.well.carbon / Math.max(1, st.well.water);
    const k = 1 - Math.exp(-c * 3.2), v = Math.round(255 * Math.pow(lerp(0.93, 0.03, k), 1 / 2.2));
    const word = c < 0.15 ? 'pale grey' : c < 0.35 ? 'light' : c < 0.6 ? 'medium' : c < 0.9 ? 'dark' : 'thick and black';
    return { css: `rgb(${v},${v},${Math.round(v * 1.04)})`, word };
  }
  function refresh() {
    ui.querySelectorAll('#i-modes button').forEach(b => b.setAttribute('aria-current', b.dataset.mode === st.mode));
    document.body.classList.toggle('i-paint', active && (st.mode === 'paint' || st.mode === 'seal'));
    if (st.mode === 'paint') {
      buttons([
        ...['goat', 'mixed', 'wolf'].map(t => ({ label: BRUSHES[t].name, pressed: st.brushType === t, on: () => pick(t) })),
        '|',
        { label: 'Water', title: 'Rinse and load with clean water', on: () => load('water') },
        { label: 'Ink', title: 'Load the whole brush from the well', on: () => load('ink') },
        { label: 'Tip', title: 'Dip just the tip in ink', on: () => load('tip') },
        { label: 'Grey', title: 'Load from the grey dish', on: () => load('grey') },
        { label: 'Blot', title: 'Squeeze some out on the dish rim', on: () => load('blot') },
      ]);
      if (flashT <= 0) hint(lastType === 'mouse' ? 'Press and drag to paint. Hold still to press harder; move fast to lift.' : 'Touch and drag to paint. Hold still to press harder.');
    } else if (st.mode === 'grind') {
      const t = tone();
      buttons([
        { label: 'Add water', on: () => addWater() },
        { chip: `<i style="background:${t.css}"></i>${t.word}` },
        { label: 'Back to painting', on: () => setMode('paint') },
      ]);
      if (flashT <= 0) hint('Rub the stick in slow circles on the stone. The longer you grind, the darker and thicker the ink.');
    } else if (st.mode === 'seal') {
      buttons([{ label: 'Cancel', on: () => setMode('paint') }]);
      hint('Tap where the seal should go.');
    } else if (st.mode === 'wall') {
      buttons([{ label: 'Hang this sheet', on: () => hang() }, { label: 'Back to painting', on: () => setMode('paint') }]);
      if (flashT <= 0) hint('');
    }
  }
  function setMode(m) { st.mode = m; hand.p = null; refresh(); }
  ui.querySelectorAll('#i-modes button').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); shell.audio.start(); setMode(b.dataset.mode); }));

  function choosePaper(afterHang = false) {
    card.innerHTML = `<h2>${afterHang ? 'Hung on the wall. A fresh sheet?' : 'A fresh sheet'}</h2>
      <p>${afterHang ? 'Pick the paper for your next painting.' : 'This clears the sheet on the desk.'}</p>
      <div class="papers">
        <button data-k="raw"><b>Raw</b><span>Unsized. Drinks the ink at once and bleeds into soft, feathered edges.</span></button>
        <button data-k="half"><b>Half-sized</b><span>Some bleed, more control. A good place to start.</span></button>
        <button data-k="sized"><b>Sized</b><span>Ink sits on top: crisp edges, and pools dry with dark rims.</span></button>
      </div>
      <button class="cancel">${afterHang ? 'Keep looking at the wall' : 'Cancel'}</button>`;
    card.hidden = false;
    card.querySelectorAll('[data-k]').forEach(b => b.addEventListener('click', async e => {
      e.stopPropagation(); card.hidden = true;
      st.nextKind = b.dataset.k;
      await newSheet(b.dataset.k);
      sound.rustle(); setMode('paint'); refreshPanel();
    }));
    card.querySelector('.cancel').addEventListener('click', e => { e.stopPropagation(); card.hidden = true; });
  }
  function refreshPanel() {
    $('#i-side').checked = st.side;
    const row = $('#i-next'); row.innerHTML = '';
    for (const k of ['raw', 'half', 'sized']) {
      const b = document.createElement('button'); b.textContent = PAPERS[k].name; b.setAttribute('aria-pressed', st.nextKind === k);
      b.addEventListener('click', e => { e.stopPropagation(); st.nextKind = k; refreshPanel(); save(); });
      row.appendChild(b);
    }
  }
  function closePanel() { panel.hidden = true; setBtn.setAttribute('aria-expanded', 'false'); }
  setBtn.addEventListener('click', e => { e.stopPropagation(); panel.hidden = !panel.hidden; setBtn.setAttribute('aria-expanded', String(!panel.hidden)); refreshPanel(); });
  panel.addEventListener('pointerdown', e => e.stopPropagation());
  card.addEventListener('pointerdown', e => e.stopPropagation());
  $('#i-side').addEventListener('change', e => { st.side = e.target.checked; for (const k in brushes) brushes[k].slant = st.side ? Math.PI / 2 : 0; save(); });
  $('#i-fresh').addEventListener('click', e => { e.stopPropagation(); closePanel(); choosePaper(false); });
  for (const k in brushes) brushes[k].slant = st.side ? Math.PI / 2 : 0;

  // ---------------- sound ----------------
  const sound = (() => {
    const A = shell.audio;
    let bus, hiss, hissG, hissF, rasp, raspG, raspF, rainG, dripT = 2;
    function build() {
      if (bus || !A.ctx) return;
      const ac = A.ctx;
      bus = A.bus('ink');
      // the brush on paper: a breath of filtered noise, grainier when dry
      hiss = A.loop(A.white, null); hissF = ac.createBiquadFilter(); hissF.type = 'bandpass'; hissF.frequency.value = 3500; hissF.Q.value = 0.8;
      hissG = ac.createGain(); hissG.gain.value = 0; hiss.connect(hissF).connect(hissG).connect(bus);
      // the stick on the stone: a soft, low rasp
      rasp = A.loop(A.white, null); raspF = ac.createBiquadFilter(); raspF.type = 'bandpass'; raspF.frequency.value = 900; raspF.Q.value = 1.2;
      raspG = ac.createGain(); raspG.gain.value = 0; rasp.connect(raspF).connect(raspG).connect(bus);
      // rain on the roof: a steady hush, plus drops
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800;
      const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 180;
      rainG = ac.createGain(); rainG.gain.value = 0.05;
      A.loop(A.brown, null).connect(hp).connect(lp).connect(rainG).connect(bus);
      const lp2 = ac.createBiquadFilter(); lp2.type = 'lowpass'; lp2.frequency.value = 4500;
      const g2 = ac.createGain(); g2.gain.value = 0.012;
      A.loop(A.white, null).connect(lp2).connect(g2).connect(bus);
    }
    const on = () => { if (!A.ctx || !A.on || !active) return false; build(); return !!bus; };
    const now = () => A.ctx.currentTime;
    return {
      step(dt, brushing, dry, rub) {
        if (!A.ctx) return;
        build();
        if (!bus) return;
        const t = now();
        hissG.gain.setTargetAtTime(brushing * 0.05, t, 0.04);
        hissF.frequency.setTargetAtTime(2500 + dry * 3500, t, 0.1);
        hissF.Q.setTargetAtTime(0.7 + dry * 2, t, 0.1);
        raspG.gain.setTargetAtTime(rub * 0.09, t, 0.05);
        raspF.frequency.setTargetAtTime(700 + rub * 500, t, 0.1);
        if (A.on && active) {
          // scattered drops on the roof, and now and then one off the eaves
          if (Math.random() < dt * 40) A.burst(bus, t + Math.random() * 0.02, 2500 + Math.random() * 4000, 4, 0.004 + Math.random() * 0.006, 0.02);
          dripT -= dt;
          if (dripT < 0) { dripT = 1.5 + Math.random() * 4; const f = 600 + Math.random() * 500; A.tone(bus, t, f, 0.012, 0.09, 0.002, f * 1.5); }
          if (dry > 0.6 && brushing > 0.2 && Math.random() < dt * 30) A.burst(bus, t, 5000 + Math.random() * 3000, 6, 0.01, 0.01);
        }
      },
      dip(depth) { if (on()) { A.burst(bus, now(), 900, 0.8, 0.05 * depth + 0.02, 0.25); A.tone(bus, now() + 0.03, 1400, 0.01, 0.12, 0.002, 2000); } },
      blot() { if (on()) A.burst(bus, now(), 1200, 1, 0.04, 0.18); },
      drip() { if (on()) for (let i = 0; i < 3; i++) { const f = 900 + Math.random() * 300; A.tone(bus, now() + i * 0.16, f, 0.04, 0.1, 0.002, f * 1.7); } },
      clack() { if (on()) A.tone(bus, now(), 1700, 0.03, 0.05, 0.001, 1300); },
      seal() { if (on()) { A.tone(bus, now(), 95, 0.12, 0.12, 0.003, 70); A.burst(bus, now(), 600, 1.5, 0.08, 0.06); } },
      rustle() { if (on()) for (let i = 0; i < 9; i++) A.burst(bus, now() + i * 0.04 + Math.random() * 0.03, 1500 + Math.random() * 3000, 0.8, 0.03, 0.08); },
    };
  })();

  // ---------------- frame ----------------
  let budget = 2.4e6;
  function resize(w, h) { R.resize(w, h, Math.min(1, Math.sqrt(budget / (w * h)))); }
  const SUN = (() => { const v = [-0.75, 0.6, 0.4], l = Math.hypot(...v); return v.map(x => x / l); })();
  let brushing = 0;
  function frame(dt, now, dest, outgoing) {
    dt = Math.min(dt, 0.1);
    st.time += dt;
    if (!outgoing && active) step(dt);
    stepCamera(dt);
    buildDynamic();
    R.draw({ vp: cam.vp, eye: cam.eye, sun: SUN, sunCol: [1.45, 1.48, 1.55], sky: [0.85, 0.88, 0.95], room: [0.24, 0.23, 0.22], time: st.time, exposure: 0.95 }, dest, shell.w, shell.h);
  }
  function step(dt) {
    if (flashT > 0) { flashT -= dt; if (flashT <= 0) refresh(); }
    if (pressT > 0) { pressT -= dt; if (pressT <= 0) $('#i-press').style.opacity = 0; }
    // painting
    const b = brush();
    let stamps = [];
    if (st.mode === 'paint' && ptr && hand.p) {
      const c = toCell(hand.p);
      const last = b.hand;
      const speed = last ? Math.hypot(c[0] - last[0], c[1] - last[1]) * CELL_MM / dt : 0;
      const p = pressure(dt, speed);
      stamps = b.move(c[0], c[1], onSheet(c) ? p : 0, dt);
      if (stamps.length) { sheet.stamps(stamps); st.lastInk = st.time; st.dirty = true; }
      brushing = lerp(brushing, clamp(speed / 150, 0, 1) * (p > 0.02 ? 1 : 0) * (b.water > 1 ? 1 : 0), 0.3);
    } else {
      brushing *= 0.8;
      if (st.mode === 'paint' && hand.p && !ptr) { const c = toCell(hand.p); b.hand = null; b.pressure = 0; void c; }
    }
    // the paper keeps drinking and drying for a few minutes after the last touch
    if (st.time - st.lastInk < 240) {
      st.acc += dt / SIM_DT;
      const n = Math.min(8, Math.floor(st.acc));
      st.acc -= n; if (st.acc > 8) st.acc = 0;
      if (n) sheet.step(n);
      sheet.view();
    }
    // grinding: the film on the face washes down into the well; water slowly evaporates
    const rubbing = (st.rubSpeed || 0) / dt;
    st.rubSpeed = 0;
    st.rub = Math.max(0, st.rub - dt * 0.004);
    st.well.water -= dt * st.well.water * 0.0004;
    if (st.mode === 'grind' && Math.random() < dt * 2) refresh();
    const dry = b.water / Math.max(1, b.capacity);
    sound.step(dt, brushing, 1 - clamp(dry * 3, 0, 1), clamp(rubbing / 0.08, 0, 1));
    // keep the sheet safe: save a few seconds after painting stops
    if (st.dirty && !ptr && st.time - st.lastSave > 8 && st.time - st.lastInk > 3) { st.dirty = false; st.lastSave = st.time; saveSheet(); save(); }
  }

  const scene = {
    id: 'ink', title: 'Ink',
    resize, frame,
    enter() { active = true; refresh(); },
    leave() { active = false; ptr = null; hand.p = null; closePanel(); document.body.classList.remove('i-paint'); if (st.dirty) { st.dirty = false; saveSheet(); } save(); },
    allowSwipe: () => !ptr && st.mode !== 'paint',
  };
  window.__ink = { st, brushes, get sheet() { return sheet; }, cam, setMode, load, newSheet, toPlane, toCell, hang, composite };
  return scene;
}
