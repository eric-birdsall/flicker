// The zen garden: a bed of crushed granite to rake, three stones with moss at their feet, a clay wall
// behind, a veranda to sit on in front, and a maple that now and then lets a leaf go.
import { createSand, seedGarden, STONES, MOSS, TOOLS, W, D, NX, NZ, DX, MAT, FLOOR } from './sand.js';
import { createGardener } from './gardener.js';
import { createRenderer, M4, Builder } from './render.js';

const CSS = `
  .g-tray { left: 50%; bottom: 16px; transform: translateX(-50%); display: flex; gap: 4px; padding: 4px; border-radius: 999px;
            background: rgb(20 18 14 / .42); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); z-index: 3; }
  .g-tray button { width: 64px; height: 56px; border: 0; border-radius: 28px; background: none; color: #f2ece0; cursor: pointer;
                   display: grid; place-items: center; gap: 1px; padding: 6px 0 4px; opacity: .7; font: 11px system-ui, -apple-system, sans-serif; text-shadow: 0 1px 3px #000; }
  .g-tray button svg { width: 26px; height: 26px; }
  .g-tray button[aria-pressed="true"] { opacity: 1; background: rgb(255 250 240 / .16); }
  .g-tray button:focus-visible { outline: 2px solid #f0e0c8; }
  #g-set { right: 16px; top: 14px; width: 40px; height: 40px; display: grid; place-items: center; opacity: .8; z-index: 3; }
  #g-set svg { width: 22px; height: 22px; }
  #g-panel { right: 16px; top: 62px; width: 236px; padding: 14px; border-radius: 16px; background: rgb(22 20 16 / .72);
             backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); z-index: 3; display: grid; gap: 10px; }
  #g-panel[hidden] { display: none; }
  #g-panel h3 { margin: 0; font-size: 12px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; opacity: .7; }
  #g-panel .row { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
  #g-panel button { padding: 9px 8px; border-radius: 10px; font-size: 13px; }
  #g-panel button[aria-pressed="true"] { background: rgb(255 250 240 / .2); }
  #g-help { inset: auto 0 112px; text-align: center; font-size: 15px; pointer-events: none; transition: opacity 1.5s; z-index: 2; }
  body.g-rake #gl { cursor: crosshair; }
  body.g-hand #gl { cursor: grab; }
  body.g-carry #gl { cursor: grabbing; }
  @media (max-width: 480px) { .g-tray { left: 10px; transform: none; gap: 0; } .g-tray button { width: min(52px, calc((100vw - 86px) / 6)); padding-inline: 2px; } #g-help { font-size: 14px; } }
`;
const ICON = {
  rake: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 9h18M5 9v5M9 9v5M13 9v5M17 9v5M21 9v5M12 9V2"/></svg>',
  fine: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M5 10h14M6 10v4M8.5 10v4M11 10v4M13.5 10v4M16 10v4M18.5 10v4M12 10V3"/></svg>',
  tine: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M7 21 17 3"/><path d="M5.5 20.5c1-.4 2.6-.4 3.5.6"/></svg>',
  board: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3" y="13" width="18" height="4" rx="1"/><path d="M12 13V4"/></svg>',
  auto: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 0 0-14.3-4M4 13a8 8 0 0 0 14.3 4M5.5 3v4.2h4.2M18.5 21v-4.2h-4.2"/><path d="M8.5 11h7M9 11v3M12 11v3M15 11v3"/></svg>',
  hand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11m0-6.5a1.5 1.5 0 0 1 3 0V11m0-5a1.5 1.5 0 0 1 3 0v6m0-3.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1.5a6 6 0 0 1-4.6-2.2L4.3 15.6a1.6 1.6 0 0 1 2.4-2.1L8 15"/></svg>',
};
const HTML = `
  <div class="ui g-tray" role="toolbar" aria-label="Garden tools">
    <button data-tool="rake" aria-pressed="true" title="Wide rake (1)">${ICON.rake}<span>Rake</span></button>
    <button data-tool="fine" aria-pressed="false" title="Fine rake (2)">${ICON.fine}<span>Fine</span></button>
    <button data-tool="tine" aria-pressed="false" title="Single point (3)">${ICON.tine}<span>Point</span></button>
    <button data-tool="board" aria-pressed="false" title="Smoothing board (4)">${ICON.board}<span>Smooth</span></button>
    <button data-tool="hand" aria-pressed="false" title="Hand: move stones, pick up leaves (5)">${ICON.hand}<span>Hand</span></button>
    <button id="g-auto" aria-pressed="false" title="Auto: the rake slowly puts the garden right when you leave it alone (6)">${ICON.auto}<span>Auto</span></button>
  </div>
  <button id="g-set" class="ui btn" aria-label="Garden settings" aria-expanded="false">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/></svg>
  </button>
  <div id="g-panel" class="ui" hidden>
    <h3>Light</h3>
    <div class="row">
      <button class="btn" data-tod="morning">Morning</button>
      <button class="btn" data-tod="afternoon">Afternoon</button>
      <button class="btn" data-tod="overcast">Overcast</button>
      <button class="btn" data-tod="moon">Moonlight</button>
    </div>
    <h3>Gravel</h3>
    <div class="row">
      <button class="btn" id="g-smooth">Smooth it all</button>
      <button class="btn" id="g-fresh">Rake it fresh</button>
    </div>
  </div>
  <div id="g-help" class="ui">Press and drag to rake · Q / E turns the rake</div>
`;

// light at different times of day (linear values; the sun direction points toward the sun)
const sunDir = (azDeg, elDeg) => {
  const a = azDeg * Math.PI / 180, e = elDeg * Math.PI / 180;
  return [Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)];
};
const LIGHTS = {
  // azimuth measured in the ground plane from +x toward +z (toward the viewer); 215° is left and behind
  morning:   { az: -35, el: 24, sun: [3.1, 2.85, 2.45], sky: [0.36, 0.46, 0.62], gnd: [0.22, 0.21, 0.18], exposure: 0.62, dapple: [[0.75, -0.45], [0.95, -0.2], [0.55, -0.6]] },
  afternoon: { az: 215, el: 19, sun: [3.3, 2.55, 1.75], sky: [0.32, 0.4, 0.55], gnd: [0.24, 0.2, 0.15], exposure: 0.62, dapple: [[-0.8, -0.45], [-1.0, -0.15], [-0.55, -0.62]] },
  overcast:  { az: 200, el: 55, sun: [0.45, 0.46, 0.48], sky: [0.95, 1.0, 1.06], gnd: [0.42, 0.41, 0.38], exposure: 0.72, dapple: [] },
  moon:      { az: -40, el: 38, sun: [0.16, 0.21, 0.32], sky: [0.018, 0.026, 0.05], gnd: [0.008, 0.008, 0.01], exposure: 1.5, dapple: [[0.7, -0.5], [0.95, -0.25]] },
};

const AUTO_WAIT = 3;       // seconds the gravel is left alone before the rake starts by itself
const KEY = 'flicker.garden.v2';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrapPi = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

export async function createGardenScene(shell) {
  const { gl, canvas } = shell;
  shell.addStyle(CSS);
  const ui = document.createElement('div');
  ui.className = 'scene-ui'; ui.dataset.scene = 'garden'; ui.hidden = true; ui.innerHTML = HTML;
  shell.root.appendChild(ui);
  const $ = sel => ui.querySelector(sel);
  let active = false;

  // ---------------- the gravel ----------------
  const S = createSand();
  let stones = STONES.map(s => S.stoneShape({ ...s }));
  const saved = await load();
  let tod = saved?.tod && LIGHTS[saved.tod] ? saved.tod : 'afternoon';
  if (saved) {
    for (const st of stones) S.placeStone(st, st.x, st.z, st.rot, { rim: false });
    for (const m of MOSS) S.addMoss(...m);
    S.restore(saved, id => stones.find(s => s.id === id));
    S.settle(400);
  } else {
    stones = seedGarden(S);
  }
  S.dirty = { i0: 0, j0: 0, i1: NX - 1, j1: NZ - 1 };
  let changedSinceSave = false;
  const gardener = createGardener(S);
  gardener.reset(saved ? saved.untidy : []);   // a garden saved before this was kept counts as untidy all over

  function reseed() {
    gardener.stop(true);
    S.h.fill(0); S.mat.fill(0); S.top.fill(0); S.tiles.fill(0);
    S.stones.length = 0; S.moss.length = 0; S.lost = 0;
    stones = seedGarden(S);
    gardener.reset([]);
    stoneCache.clear(); stonesDirty = true;
    leaves.length = 0;
    changedSinceSave = true;
  }

  const R = createRenderer(gl, S);

  // ---------------- the static surroundings ----------------
  // a rectangle from origin o spanning edges ex, ey, with uv in metres along them
  function rect(B, o, ex, ey, col, m) {
    const p1 = [o[0] + ex[0], o[1] + ex[1], o[2] + ex[2]], p2 = [p1[0] + ey[0], p1[1] + ey[1], p1[2] + ey[2]], p3 = [o[0] + ey[0], o[1] + ey[1], o[2] + ey[2]];
    const lx = Math.hypot(...ex), ly = Math.hypot(...ey);
    B.tri(o, p1, p2, col, m, [0, 0], [lx, 0], [lx, ly]);
    B.tri(o, p2, p3, col, m, [0, 0], [lx, ly], [0, ly]);
  }
  // an axis-aligned block, uv running along its longer horizontal side
  function block(B, x0, y0, z0, x1, y1, z1, col, m) {
    const alongX = (x1 - x0) >= (z1 - z0);
    const faces = [
      [[x0, y1, z1], [x1 - x0, 0, 0], [0, 0, z0 - z1]],   // top
      [[x0, y0, z1], [x1 - x0, 0, 0], [0, y1 - y0, 0]],   // front
      [[x1, y0, z0], [x0 - x1, 0, 0], [0, y1 - y0, 0]],   // back
      [[x1, y0, z1], [0, 0, z0 - z1], [0, y1 - y0, 0]],   // right
      [[x0, y0, z0], [0, 0, z1 - z0], [0, y1 - y0, 0]],   // left
    ];
    for (const [o, ex, ey] of faces) {
      const exIsX = Math.abs(ex[0]) > 0;
      if (alongX === exIsX || (ex[1] === 0 && ey[1] === 0 && alongX)) rect(B, o, ex, ey, col, m);
      else rect(B, [o[0] + ex[0], o[1] + ex[1], o[2] + ex[2]], ey, ex.map(v => -v), col, m);
    }
  }
  const HW = W / 2, HD = D / 2, FR = 0.075;   // half sizes of the bed, width of the timber frame
  const WALLZ = -HD - FR - 0.5, VERZ = HD + FR + 0.22, VERY = 0.42;
  function buildStatic() {
    const B = Builder();
    // timber edging, its top a little proud of the gravel
    const T = [0.2, 0.17, 0.14];
    block(B, -HW - FR, FLOOR - 0.02, -HD - FR, HW + FR, 0.025, -HD, T, 3);
    block(B, -HW - FR, FLOOR - 0.02, HD, HW + FR, 0.025, HD + FR, T, 3);
    block(B, -HW - FR, FLOOR - 0.02, -HD, -HW, 0.025, HD, T, 3);
    block(B, HW, FLOOR - 0.02, -HD, HW + FR, 0.025, HD, T, 3);
    // moss and pebbles round the bed, out to the wall, the veranda and the sides
    const G = [0.2, 0.3, 0.1], X = 4;
    rect(B, [-X, 0, -HD - FR], [2 * X, 0, 0], [0, 0, WALLZ + HD + FR], G, 5);
    rect(B, [-X, 0, VERZ], [2 * X, 0, 0], [0, 0, HD + FR - VERZ], G, 5);
    rect(B, [-X, 0, HD + FR], [X - HW - FR, 0, 0], [0, 0, -D - 2 * FR], G, 5);
    rect(B, [HW + FR, 0, HD + FR], [X - HW - FR, 0, 0], [0, 0, -D - 2 * FR], G, 5);
    // the clay wall and its tiled coping
    const WH = 1.25, WT = 0.2;
    block(B, -X, 0, WALLZ - WT, X, WH, WALLZ, [0.6, 0.45, 0.32], 1);
    const tile = [0.16, 0.16, 0.17];
    rect(B, [-X, WH + 0.1, WALLZ - WT / 2], [2 * X, 0, 0], [0, -0.13, WT / 2 + 0.16], tile, 2);
    rect(B, [X, WH + 0.1, WALLZ - WT / 2], [-2 * X, 0, 0], [0, -0.13, -WT / 2 - 0.16], tile, 2);
    rect(B, [-X, WH - 0.03, WALLZ + 0.16], [2 * X, 0, 0], [0, -0.035, 0], tile, 2);
    // the veranda: oiled boards on a deep beam, its edge facing the garden
    block(B, -X, 0, VERZ, X, VERY - 0.03, VERZ + 0.05, [0.22, 0.15, 0.09], 4);
    block(B, -X, VERY - 0.03, VERZ, X, VERY, VERZ + 2.2, [0.3, 0.2, 0.12], 4);
    // a bamboo fence along the right, tied in three rows
    const BAM = [0.6, 0.55, 0.32];
    for (let z = WALLZ + 0.04; z < VERZ - 0.02; z += 0.052) {
      const h = 1.05 + 0.04 * Math.sin(z * 37);
      B.cyl([HW + 0.42, 0, z], [HW + 0.42, h, z], 0.022, 0.02, BAM.map(c => c * (0.9 + 0.2 * Math.sin(z * 91))), 7, 8);
    }
    for (const y of [0.22, 0.62, 0.98]) B.cyl([HW + 0.39, y, WALLZ], [HW + 0.39, y, VERZ], 0.012, 0.012, [0.42, 0.36, 0.2], 7, 6);
    // the maple: a trunk at the left, a low branch reaching out over the corner of the bed
    const bark = [0.24, 0.2, 0.17];
    const trunk = [[-HW - 0.55, 0, -HD + 0.15], [-HW - 0.5, 0.55, -HD + 0.22], [-HW - 0.35, 0.9, -HD + 0.35]];
    B.cyl(trunk[0], trunk[1], 0.075, 0.06, bark, 8, 12);
    B.cyl(trunk[1], trunk[2], 0.06, 0.045, bark, 8, 12);
    for (const br of BRANCHES) { B.cyl(br[0], br[1], br[2], br[3], bark, 8, 8); }
    R.setStatic(B.f32());
  }
  // branch segments [from, to, r0, r1] and the leaf clusters along them [x, y, z, radius]
  const BRANCHES = [
    [[-HW - 0.35, 0.9, -HD + 0.35], [-HW + 0.15, 1.0, -HD + 0.5], 0.045, 0.03],
    [[-HW + 0.15, 1.0, -HD + 0.5], [-HW + 0.55, 0.98, -HD + 0.75], 0.03, 0.015],
    [[-HW + 0.15, 1.0, -HD + 0.5], [-HW + 0.3, 1.15, -HD + 0.2], 0.025, 0.012],
    [[-HW - 0.35, 0.9, -HD + 0.35], [-HW - 0.2, 1.25, -HD + 0.05], 0.04, 0.02],
  ];
  const CLUSTERS = [
    [-HW + 0.5, 1.02, -HD + 0.72, 0.2], [-HW + 0.2, 1.06, -HD + 0.52, 0.22], [-HW + 0.32, 1.18, -HD + 0.2, 0.2],
    [-HW - 0.15, 1.28, -HD + 0.05, 0.24], [-HW - 0.25, 1.05, -HD + 0.4, 0.18],
  ];
  buildStatic();

  // the maple's leaves on the branch: fixed, but they shiver a little in the wind
  const treeLeaves = [];
  {
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const [cx, cy, cz, r] of CLUSTERS) for (let n = 0; n < 70; n++) {
      const a = rnd() * 6.28, b = Math.acos(rnd() * 2 - 1), d = Math.cbrt(rnd()) * r;
      treeLeaves.push({
        x: cx + Math.sin(b) * Math.cos(a) * d, y: cy + Math.cos(b) * d * 0.55, z: cz + Math.sin(b) * Math.sin(a) * d,
        yaw: rnd() * 6.28, tilt: 0.3 + rnd() * 0.9, s: 0.026 + rnd() * 0.012, ph: rnd() * 6.28,
        col: leafColour(rnd()),
      });
    }
  }
  function leafColour(r) {
    // acer palmatum in mid-autumn: mostly crimson and scarlet, some orange, a few still green-gold
    return r < 0.45 ? [0.42, 0.04, 0.03] : r < 0.75 ? [0.62, 0.1, 0.03] : r < 0.92 ? [0.75, 0.28, 0.04] : [0.55, 0.45, 0.08];
  }

  // ---------------- stones: meshes built once in their own frame, moved when they move ----------------
  const stoneCache = new Map();
  let stonesDirty = true;
  const STONE_COL = { tall: [0.2, 0.21, 0.23], flat: [0.27, 0.24, 0.21], round: [0.25, 0.25, 0.245] };
  function stoneLocal(st) {
    if (stoneCache.has(st.id)) return stoneCache.get(st.id);
    const NA = 64, NR = 22, out = [];
    const P = (a, t) => {
      const rho = t >= 1 ? 1 : Math.sin(t * Math.PI / 2);
      const R0 = st.radius(a) * (t > 1 ? 1 + (t - 1) * 0.02 : rho * 0.999);
      const u = Math.cos(a) * R0, v = Math.sin(a) * R0;
      const y = t > 1 ? -st.embed - 0.03 : st.height(u, v);
      const e = 0.0025;
      let n;
      if (t > 1 || t > 0.985) { n = [Math.cos(a), 0.15, Math.sin(a)]; }
      else n = [-(st.height(u + e, v) - st.height(u - e, v)) / (2 * e), 1, -(st.height(u, v + e) - st.height(u, v - e)) / (2 * e)];
      const l = Math.hypot(...n);
      return [u, y, v, n[0] / l, n[1] / l, n[2] / l];
    };
    const rings = [];
    for (let r = 0; r <= NR + 1; r++) {
      const t = r <= NR ? r / NR : 1.5, ring = [];
      for (let k = 0; k <= NA; k++) ring.push(P(k / NA * Math.PI * 2, t));
      rings.push(ring);
    }
    for (let r = 0; r < rings.length - 1; r++) for (let k = 0; k < NA; k++) {
      const a = rings[r][k], b = rings[r][k + 1], c = rings[r + 1][k], d = rings[r + 1][k + 1];
      out.push(a, c, b, b, c, d);
    }
    stoneCache.set(st.id, out);
    return out;
  }
  function buildStones() {
    const all = [];
    const list = stones.slice();
    for (const st of list) {
      const loc = stoneLocal(st), col = STONE_COL[st.id] || [0.35, 0.35, 0.35];
      const c = Math.cos(st.rot), s = Math.sin(st.rot);
      const lift = st === carry?.st ? carry.lift : 0;
      const ox = st.x - HW, oz = st.z - HD;
      for (const [u, y, v, nx, ny, nz] of loc) {
        all.push(ox + u * c - v * s, y + lift, oz + u * s + v * c, nx * c - nz * s, ny, nx * s + nz * c, col[0], col[1], col[2], 6, 0, 0);
      }
    }
    R.setStones(new Float32Array(all));
    stonesDirty = false;
  }

  // ---------------- camera ----------------
  const cam = { zoom: 1, tx: 0, tz: -0.04, vp: null, inv: null, eye: [0, 0, 0] };
  function updateCamera() {
    const aspect = shell.w / shell.h, fov = 40 * Math.PI / 180;
    const tanH = Math.tan(fov / 2) * aspect;
    const portrait = aspect < 1;
    const el = (portrait ? 62 : 47) * Math.PI / 180;
    let dist = Math.max(2.55, (portrait ? 1.18 : 1.32) / tanH);
    dist /= cam.zoom;
    const t = [cam.tx, 0, cam.tz];
    cam.eye = [t[0], Math.sin(el) * dist, t[2] + Math.cos(el) * dist];
    const proj = M4.perspective(fov, aspect, 0.05, 30);
    const view = M4.lookAt(cam.eye, t);
    cam.vp = M4.mul(proj, view);
    cam.inv = M4.invert(cam.vp);
  }
  // the point of the bed under a screen pixel (bed coordinates, metres), or null
  function pick(px, py) {
    const nx = px / shell.w * 2 - 1, ny = 1 - py / shell.h * 2;
    const un = (x, y, z) => {
      const m = cam.inv, w = m[3] * x + m[7] * y + m[11] * z + m[15];
      return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, (m[2] * x + m[6] * y + m[10] * z + m[14]) / w];
    };
    const a = un(nx, ny, -1), b = un(nx, ny, 1);
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    if (d[1] >= 0) return null;
    let y = 0, t = 0;
    for (let k = 0; k < 4; k++) {
      t = (y - a[1]) / d[1];
      const x = a[0] + d[0] * t + HW, z = a[2] + d[2] * t + HD;
      y = (x > 0 && z > 0 && x < W && z < D) ? S.sample(x, z) : 0;
    }
    return [a[0] + d[0] * t + HW, a[2] + d[2] * t + HD];
  }

  // ---------------- tools ----------------
  const tool = {
    kind: 'rake', angle: Math.PI / 2, lock: false, turning: 0,
    x: W / 2, z: D / 2, tx: W / 2, tz: D / 2, seen: false, down: false, stroke: null,
    pressure: 1, dir: [1, 0], speed: 0, lastX: 0, lastZ: 0, lift: 0.04,
  };
  const hand = tool;
  let carry = null;          // { st, ox, oz, from: [x, z, rot], lift }
  function setTool(k) {
    endStroke();
    tool.kind = k;
    ui.querySelectorAll('[data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === k));
    document.body.classList.toggle('g-rake', active && k !== 'hand');
    document.body.classList.toggle('g-hand', active && k === 'hand');
  }
  ui.querySelectorAll('[data-tool]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); setTool(b.dataset.tool); }));

  // ---------------- the rake that works by itself ----------------
  // With Auto on, once the gravel has been left alone for a moment the gardener sets to work on whatever
  // is untidy. Touching the bed takes the rake back; it picks up again when the hand has gone.
  const auto = { on: !!saved?.auto, idle: 0 };
  const autoBtn = $('#g-auto');
  autoBtn.setAttribute('aria-pressed', auto.on);
  function setAuto(on) {
    auto.on = on; changedSinceSave = true;
    autoBtn.setAttribute('aria-pressed', on);
    if (!on) { gardener.stop(); help(false); return; }
    auto.idle = AUTO_WAIT - 0.5;      // just asked for: start almost at once
    say(gardener.bad.size ? 'The rake will slowly put the garden right' : 'Make a mess, then leave it: the rake will put it right');
  }
  autoBtn.addEventListener('click', e => { e.stopPropagation(); setAuto(!auto.on); });
  function stepAuto(dt) {
    if (tool.down || smoothing) { auto.idle = 0; gardener.stop(true); return; }
    auto.idle += dt;
    if (auto.on && auto.idle > AUTO_WAIT) gardener.start();
    if (!gardener.busy) return;
    const g = gardener.tool, ox = g.x, oz = g.z;
    gardener.step(dt);
    changedSinceSave = true;
    if (g.down) pushLeaves(g, g.half, g.x - ox, g.z - oz);
    for (const L of leaves) if (L.landed && L.x > 0 && L.z > 0 && L.x < W && L.z < D) L.y = S.sample(L.x, L.z) + 0.003;
  }

  function beginStroke(p) {
    gardener.stop(true);
    tool.x = tool.tx = p[0]; tool.z = tool.tz = p[1];
    tool.down = true;
    if (tool.kind === 'hand') {
      const st = S.stoneAt(p[0], p[1]);
      if (st) {
        S.liftStone(st);
        carry = { st, ox: st.x - p[0], oz: st.z - p[1], from: [st.x, st.z, st.rot], lift: 0 };
        stonesDirty = true;
        document.body.classList.add('g-carry');
        sound.stoneLift();
        return;
      }
      // pick up a leaf if one is close
      let best = null, bd = 0.035;
      for (const L of leaves) if (L.landed) { const d = Math.hypot(L.x - p[0], L.z - p[1]); if (d < bd) { bd = d; best = L; } }
      if (best) { leaves.splice(leaves.indexOf(best), 1); sound.rustle(); changedSinceSave = true; }
      return;
    }
    if (tool.kind === 'board') tool.stroke = S.board(0);
    else tool.stroke = S.rake(TOOLS[tool.kind], tool.pressure);
    tool.stroke.move(tool.x, tool.z, tool.angle, tool.pressure);
    help(false);
  }
  function endStroke() {
    tool.down = false; auto.idle = 0;
    if (tool.stroke) { tool.stroke.end(); tool.stroke = null; changedSinceSave = true; }
    tool.lock = false;
    if (carry) {
      const { st } = carry;
      const x = st.x, z = st.z;
      if (S.canPlace(st, x, z, st.rot)) S.placeStone(st, x, z, st.rot);
      else { const [fx, fz, fr] = carry.from; S.placeStone(st, fx, fz, fr); }
      sound.thunk(st);
      gardener.damageAll();
      carry = null; stonesDirty = true; changedSinceSave = true;
      document.body.classList.remove('g-carry');
    }
  }

  // move the tool toward where the hand is: a steady hand, and a rake head that trails like a towed bar
  function stepTool(dt) {
    const k = 1 - Math.exp(-dt / 0.08);
    const ox = tool.x, oz = tool.z;
    tool.x += (tool.tx - tool.x) * k;
    tool.z += (tool.tz - tool.z) * k;
    const m = 0.03;
    tool.x = clamp(tool.x, m, W - m); tool.z = clamp(tool.z, m, D - m);
    const mx = tool.x - ox, mz = tool.z - oz, dist = Math.hypot(mx, mz);
    tool.speed += (dist / Math.max(dt, 1e-3) - tool.speed) * Math.min(1, dt * 12);
    if (tool.turning) { tool.angle += tool.turning * dt * 1.6; tool.lock = true; if (carry) carry.st.rot += tool.turning * dt * 1.2; }
    if (dist > 1e-5) {
      tool.dir = [mx / dist, mz / dist];
      if (!tool.lock && tool.kind !== 'hand') {
        // the bar swings to lie across the pull, faster the further it is dragged
        const want = Math.atan2(mz, mx) + Math.PI / 2;
        let d = wrapPi(want - tool.angle);
        if (d > Math.PI / 2) d -= Math.PI; else if (d < -Math.PI / 2) d += Math.PI;
        tool.angle += d * Math.min(1, dist / (tool.kind === 'tine' ? 0.01 : 0.05));
      }
    }
    if (carry) {
      carry.st.x = clamp(tool.x + carry.ox, 0.05, W - 0.05); carry.st.z = clamp(tool.z + carry.oz, 0.05, D - 0.05);
      carry.lift += (0.05 - carry.lift) * Math.min(1, dt * 8);
      stonesDirty = true;
    }
    if (tool.stroke && (dist > 1e-6 || tool.turning)) {
      // long moves are split so the head turns smoothly through them
      const n = Math.max(1, Math.ceil(dist / 0.006));
      for (let s = 1; s <= n; s++) tool.stroke.move(ox + mx * s / n, oz + mz * s / n, tool.angle, tool.pressure);
      const half = tool.kind === 'board' ? TOOLS.board.length / 2 : (TOOLS[tool.kind].tines - 1) * TOOLS[tool.kind].spacing / 2 + 0.02;
      gardener.damage(tool.x, tool.z, half);
      pushLeaves(tool, half, mx, mz);
    }
  }
  // leaves in the way ride along in front of the head
  function pushLeaves(t, half, mx, mz) {
    for (const L of leaves) {
      if (!L.landed) continue;
      const rx = L.x - t.x, rz = L.z - t.z;
      const along = rx * Math.cos(t.angle) + rz * Math.sin(t.angle), across = rx * t.dir[0] + rz * t.dir[1];
      if (Math.abs(along) < half && across > -0.01 && across < 0.035) { L.x += mx; L.z += mz; L.y = S.sample(L.x, L.z) + 0.002; }
    }
  }

  // ---------------- leaves ----------------
  const leaves = [];   // { x, y, z, vx, vy, vz, yaw, tilt, spin, ph, col, landed, s }
  let nextLeaf = 6 + Math.random() * 12;
  function dropLeaf() {
    const c = CLUSTERS[(Math.random() * CLUSTERS.length) | 0];
    const a = Math.random() * 6.28, d = Math.random() * c[3];
    leaves.push({
      x: c[0] + Math.cos(a) * d + HW, y: c[1] - c[3] * 0.3, z: c[2] + Math.sin(a) * d + HD,
      vx: 0, vy: 0, vz: 0, yaw: Math.random() * 6.28, tilt: 0, spin: (Math.random() - 0.5) * 3, ph: Math.random() * 6.28,
      col: leafColour(Math.random()), landed: false, s: 0.028 + Math.random() * 0.01, t: 0,
    });
    if (leaves.length > 40) { const i = leaves.findIndex(l => l.landed); if (i >= 0) leaves.splice(i, 1); }
  }
  function stepLeaves(dt, time) {
    if ((nextLeaf -= dt) < 0) { dropLeaf(); nextLeaf = 25 + Math.random() * 50; }
    for (const L of leaves) {
      if (L.landed) continue;
      L.t += dt;
      // a falling leaf swings side to side as it glides, settling at ~0.6 m/s
      const sw = Math.sin(L.t * 3.1 + L.ph);
      L.vx = 0.22 * sw + 0.05 * wind(time); L.vz = 0.12 * Math.cos(L.t * 2.3 + L.ph);
      L.vy = -0.45 - 0.25 * Math.abs(sw);
      L.x += L.vx * dt; L.y += L.vy * dt; L.z += L.vz * dt;
      L.yaw += L.spin * dt; L.tilt = 0.7 * sw;
      const inBed = L.x > 0 && L.z > 0 && L.x < W && L.z < D;
      const ground = inBed ? S.sample(L.x, L.z) : (L.z - HD > VERZ ? VERY : 0);
      if (L.y <= ground + 0.003) { L.y = ground + 0.003; L.landed = true; L.tilt = (Math.random() - 0.5) * 0.3; }
    }
  }
  const wind = t => Math.sin(t * 0.31) * 0.6 + Math.sin(t * 0.73 + 1) * 0.3 + Math.sin(t * 1.9) * 0.1;
  function leafQuad(out, x, y, z, yaw, tilt, s, col) {
    // the leaf lies in a plane tilted about its own x axis, then turned by yaw
    const cy = Math.cos(yaw), sy = Math.sin(yaw), ct = Math.cos(tilt), stt = Math.sin(tilt);
    const ax = [cy, 0, sy];                                  // across the leaf
    const ay = [-sy * ct, stt, cy * ct];                     // stem to tip
    const n = [ax[1] * ay[2] - ax[2] * ay[1], ax[2] * ay[0] - ax[0] * ay[2], ax[0] * ay[1] - ax[1] * ay[0]];
    const P = (u, v) => [x + (ax[0] * u + ay[0] * v) * s, y + (ax[1] * u + ay[1] * v) * s, z + (ax[2] * u + ay[2] * v) * s];
    const V = (u, v) => { const p = P(u, v); out.push(p[0], p[1], p[2], u, v, n[0], n[1], n[2], col[0], col[1], col[2]); };
    V(-1, -1); V(1, -1); V(1, 1); V(-1, -1); V(1, 1); V(-1, 1);
  }
  function buildLeaves(time) {
    const out = [];
    const w = wind(time);
    for (const L of treeLeaves) {
      const sh = 0.12 * Math.sin(time * 2.2 + L.ph) * (0.5 + 0.5 * w);
      leafQuad(out, L.x, L.y, L.z, L.yaw + sh, L.tilt + sh, L.s, L.col);
    }
    for (const L of leaves) leafQuad(out, L.x - HW, L.y, L.z - HD, L.yaw, L.landed ? L.tilt - 0.0 : L.tilt, L.s, L.col);
    R.setLeaves(new Float32Array(out));
  }

  // ---------------- tool meshes and their shadows ----------------
  const WOOD = [0.72, 0.6, 0.42], BAMBOO = [0.62, 0.56, 0.33];
  function buildTool(caps) {
    const B = Builder();
    const self = gardener.tool.seen, tool = self ? gardener.tool : hand;   // one rake: the gardener has it, or you do
    const show = self || tool.down || (tool.seen && tool.hover);
    if (!show || tool.kind === 'hand') { R.setDynamic(B.f32()); return; }
    const x = tool.x - HW, z = tool.z - HD;
    const bx = Math.cos(tool.angle), bz = Math.sin(tool.angle);
    const fx = tool.dir[0], fz = tool.dir[1];
    // the handle leans toward whoever is pulling: the way the head is travelling
    const across = [-bz, 0, bx];
    const s = Math.sign(across[0] * fx + across[2] * fz) || 1;
    const pull = self ? [tool.pull[0], 0, tool.pull[1]] : [across[0] * s, 0, across[2] * s];
    const ref = tool.stroke && tool.stroke.ref !== null && tool.stroke.ref !== undefined ? tool.stroke.ref : self ? tool.ref : S.sample(tool.x, tool.z);
    if (!self) tool.lift += ((tool.down ? 0 : 0.035) - tool.lift) * 0.25;
    if (tool.kind === 'board') {
      const L = (tool.length || TOOLS.board.length) / 2, y = ref + tool.lift;
      const c = [x, y + 0.04, z];
      B.box(c, [L, 0.04, 0.009], [bx, 0, bz], [0, 1, 0], across, WOOD, 7);
      const top = [x + pull[0] * 0.5, y + 0.85, z + pull[2] * 0.5];
      B.cyl([x, y + 0.07, z], top, 0.014, 0.013, BAMBOO, 7, 8);
      caps.push([x - bx * L, y + 0.04, z - bz * L, 0.04], [x + bx * L, y + 0.04, z + bz * L, 0.04]);
      caps.push([x, y + 0.07, z, 0.014], top.concat(0.014));
      R.setDynamic(B.f32());
      return;
    }
    const spec = tool.spec || TOOLS[tool.kind];
    const bite = tool.down ? spec.depth * clamp(tool.pressure, 0.2, 1.6) * Math.min(1, (tool.stroke?.travel || 0) / 0.02) : 0;
    const yb = Math.max(FLOOR + 0.004, ref - bite) + tool.lift;
    if (tool.kind === 'tine') {
      const top = [x + pull[0] * 0.55, yb + 0.95, z + pull[2] * 0.55];
      B.cyl([x, yb, z], top, 0.006, 0.016, BAMBOO, 7, 8);
      caps.push([x, yb, z, 0.01], top.concat(0.016));
      R.setDynamic(B.f32());
      return;
    }
    const half = (spec.tines - 1) * spec.spacing / 2 + spec.r + 0.02;
    const barY = yb + 0.045;
    const barH = tool.kind === 'rake' ? 0.022 : 0.015, barD = tool.kind === 'rake' ? 0.03 : 0.02;
    B.box([x, barY + barH, z], [half, barH, barD / 2], [bx, 0, bz], [0, 1, 0], across, WOOD, 7);
    for (let k = 0; k < spec.tines; k++) {
      const o = (k - (spec.tines - 1) / 2) * spec.spacing;
      const tx = x + bx * o, tz = z + bz * o;
      const th = (barY - yb) / 2;
      // wide wooden teeth taper to a rounded point
      B.box([tx, yb + th, tz], [spec.r * 0.9, th, barD * 0.4], [bx, 0, bz], [0, 1, 0], across, WOOD.map(c => c * 0.92), 7);
    }
    const top = [x + pull[0] * 0.7, barY + 1.1, z + pull[2] * 0.7];
    B.cyl([x, barY + barH, z], top, 0.016, 0.015, BAMBOO, 7, 8);
    caps.push([x - bx * half, barY, z - bz * half, 0.035], [x + bx * half, barY, z + bz * half, 0.035]);
    caps.push([x, barY + barH, z, 0.016], top.concat(0.016));
    R.setDynamic(B.f32());
  }

  // ---------------- light ----------------
  const light = { ...structuredClone(LIGHTS[tod]) };
  let lightT = 1, lightFrom = null;
  function setLight(k) {
    if (!LIGHTS[k]) return;
    tod = k; lightFrom = structuredClone(light); lightT = 0;
    $('#g-panel').querySelectorAll('[data-tod]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tod === k));
    changedSinceSave = true;
  }
  function stepLight(dt) {
    if (lightT >= 1) return;
    lightT = Math.min(1, lightT + dt / 3);
    const e = lightT * lightT * (3 - 2 * lightT), to = LIGHTS[tod], f = lightFrom;
    const mix = (a, b) => a + (b - a) * e;
    let da = wrapPi((to.az - f.az) * Math.PI / 180) * 180 / Math.PI;
    light.az = f.az + da * e; light.el = mix(f.el, to.el);
    for (const k of ['sun', 'sky', 'gnd']) light[k] = f[k].map((v, i) => mix(v, to[k][i]));
    light.exposure = mix(f.exposure, to.exposure);
    light.dapple = e < 0.5 ? f.dapple : to.dapple;
    light.dappleK = e < 0.5 ? 1 - 2 * e : 2 * e - 1;
  }

  // ---------------- sound ----------------
  const sound = (() => {
    const A = shell.audio;
    let built = false, bus, scrape, scrapeBP, scrapeG, hush, hushG, windG, windF, water;
    let nextKnock = 30 + Math.random() * 40, nextDrip = 0, grainDebt = 0;
    function build() {
      if (built || !A.ctx) return;
      built = true;
      const ac = A.ctx;
      bus = A.bus('garden');
      // gravel under a rake: a bed of tiny grain-on-grain clicks, band-limited, gain driven by the work done
      scrapeG = ac.createGain(); scrapeG.gain.value = 0;
      scrapeBP = ac.createBiquadFilter(); scrapeBP.type = 'bandpass'; scrapeBP.frequency.value = 3200; scrapeBP.Q.value = 0.8;
      const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
      scrape = A.loop(A.white, null); scrape.connect(hp).connect(scrapeBP).connect(scrapeG).connect(bus);
      // the board: a softer, lower hush
      hushG = ac.createGain(); hushG.gain.value = 0;
      const hbp = ac.createBiquadFilter(); hbp.type = 'bandpass'; hbp.frequency.value = 1300; hbp.Q.value = 0.6;
      hush = A.loop(A.white, null); hush.connect(hbp).connect(hushG).connect(bus);
      // wind through bamboo and the maple: brown noise, slowly swelling
      windG = ac.createGain(); windG.gain.value = 0.05;
      windF = ac.createBiquadFilter(); windF.type = 'lowpass'; windF.frequency.value = 500;
      const wbp = ac.createBiquadFilter(); wbp.type = 'peaking'; wbp.frequency.value = 900; wbp.gain.value = 6; wbp.Q.value = 0.8;
      A.loop(A.brown, null).connect(windF).connect(wbp).connect(windG).connect(bus);
      // a little water running somewhere beyond the wall
      water = ac.createGain(); water.gain.value = 0.5;
      const wlp = ac.createBiquadFilter(); wlp.type = 'lowpass'; wlp.frequency.value = 3500;
      water.connect(wlp).connect(bus);
    }
    const on = () => A.ctx && A.on && active;
    function step(dt, time) {
      if (!A.ctx) return;
      build();
      if (!built) return;
      const ac = A.ctx, now = ac.currentTime;
      // tools
      const tool = gardener.tool.seen ? gardener.tool : hand;
      const working = tool.down && (tool.stroke || tool === gardener.tool) ? Math.min(1, tool.speed / 0.5) : 0;
      const spec = tool.spec || TOOLS[tool.kind] || TOOLS.rake;
      const teeth = tool.kind === 'board' || tool.kind === 'hand' ? 0 : Math.sqrt(spec.tines) * spec.depth / 0.012;
      scrapeG.gain.setTargetAtTime(tool.kind === 'board' ? 0 : working * 0.09 * teeth * clamp(tool.pressure, 0.3, 1.4), now, 0.05);
      scrapeBP.frequency.setTargetAtTime(2400 + 2600 * working, now, 0.1);
      hushG.gain.setTargetAtTime(tool.kind === 'board' ? working * 0.08 : 0, now, 0.06);
      // separate grains knocking over: more of them the faster the rake goes
      if (working > 0.02 && on() && teeth > 0) {
        grainDebt += dt * working * 60 * (spec.tines / 4);
        while (grainDebt > 1) { grainDebt -= 1; A.burst(bus, now + Math.random() * 0.03, 2500 + Math.random() * 5000, 6, 0.02 + Math.random() * 0.03, 0.01 + Math.random() * 0.01); }
      }
      // wind
      const w = wind(time);
      windG.gain.setTargetAtTime(0.035 + 0.035 * Math.max(0, w), now, 0.8);
      windF.frequency.setTargetAtTime(380 + 260 * Math.max(0, w), now, 0.8);
      if (!on()) return;
      // water: a quiet stream of drips and bubbles
      if ((nextDrip -= dt) < 0) {
        nextDrip = 0.05 + Math.random() * 0.25;
        const f = 900 + Math.random() * 1400;
        A.tone(water, now, f, 0.006 + Math.random() * 0.01, 0.05 + Math.random() * 0.05, 0.004, f * (1.3 + Math.random() * 0.4));
      }
      // the shishi-odoshi: a bamboo tube fills, tips, and knocks against its stone
      if ((nextKnock -= dt) < 0) { nextKnock = 40 + Math.random() * 50; knock(now + 0.05); }
    }
    function knock(t) {
      const A2 = A;
      const f = 410 + Math.random() * 20;
      // a hollow tube: inharmonic partials of a free-free bar, the first strongest, all dropping a little in pitch
      [[1, 0.16, 0.45], [2.32, 0.07, 0.22], [4.25, 0.035, 0.11], [6.63, 0.02, 0.06]].forEach(([r, a, d]) => A2.tone(bus, t, f * r, a, d, 0.0015, f * r * 0.985));
      A2.burst(bus, t, 1200, 1.2, 0.18, 0.04, 0.0008);
      // it bounces once, softer
      const t2 = t + 0.16 + Math.random() * 0.04;
      [[1, 0.05, 0.3], [2.32, 0.02, 0.15]].forEach(([r, a, d]) => A2.tone(bus, t2, f * r, a, d, 0.0015, f * r * 0.985));
      A2.burst(bus, t2, 1400, 1.2, 0.05, 0.03, 0.0008);
      // the water pouring out of the tube
      for (let i = 0; i < 14; i++) A2.burst(bus, t + 0.05 + i * 0.02 + Math.random() * 0.02, 700 + Math.random() * 900, 5, 0.03, 0.06);
    }
    return {
      step,
      thunk(st) {
        if (!on()) return;
        const t = A.ctx.currentTime, m = st.H * st.rx * st.rz;
        A.tone(bus, t, 110 - 200 * m, 0.25, 0.18, 0.003, 60);
        A.burst(bus, t, 320, 1.5, 0.22, 0.09, 0.002);
        // gravel shuffling back round its foot
        for (let i = 0; i < 10; i++) A.burst(bus, t + 0.05 + Math.random() * 0.35, 3000 + Math.random() * 4000, 6, 0.03 + Math.random() * 0.03, 0.012);
      },
      stoneLift() {
        if (!on()) return;
        const t = A.ctx.currentTime;
        for (let i = 0; i < 8; i++) A.burst(bus, t + Math.random() * 0.25, 2500 + Math.random() * 4500, 6, 0.025, 0.012);
      },
      rustle() {
        if (!on()) return;
        const t = A.ctx.currentTime;
        for (let i = 0; i < 6; i++) A.burst(bus, t + i * 0.02 + Math.random() * 0.02, 4000 + Math.random() * 3000, 2, 0.04, 0.03);
      },
      knock,
    };
  })();

  // ---------------- input ----------------
  const pointers = new Map();
  let pinch = null, lastTap = { t: 0, x: 0, y: 0 };
  const pos = e => [e.clientX * shell.dpr, e.clientY * shell.dpr];
  function pinchState() {
    const [a, b] = [...pointers.values()];
    return { d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
  }
  canvas.addEventListener('pointerdown', e => {
    if (!active || e.button > 0) return;
    closePanel();
    const p = pos(e);
    pointers.set(e.pointerId, p);
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    if (pointers.size === 2) {
      // a second finger: stop raking and zoom or pan instead
      endStroke(); cancelStroke = true;
      pinch = { ...pinchState(), zoom: cam.zoom, tx: cam.tx, tz: cam.tz };
      return;
    }
    if (pointers.size > 2) return;
    const now = performance.now();
    if (now - lastTap.t < 320 && Math.hypot(p[0] - lastTap.x, p[1] - lastTap.y) < 30 * shell.dpr && cam.zoom > 1.01) {
      cam.zoom = 1; cam.tx = 0; cam.tz = -0.04; updateCamera();
    }
    lastTap = { t: now, x: p[0], y: p[1] };
    cancelStroke = false;
    const q = pick(p[0], p[1]);
    if (!q || q[0] < 0 || q[1] < 0 || q[0] > W || q[1] > D) return;
    tool.pressure = e.pointerType === 'pen' && e.pressure > 0 ? 0.35 + e.pressure * 1.3 : (e.shiftKey ? 0.5 : 1);
    tool.seen = true;
    beginStroke(q);
  });
  let cancelStroke = false;
  canvas.addEventListener('pointermove', e => {
    if (!active) return;
    const p = pos(e);
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
    if (pinch && pointers.size === 2) {
      const s = pinchState();
      cam.zoom = clamp(pinch.zoom * s.d / pinch.d, 1, 3);
      updateCamera();
      return;
    }
    if (e.pointerType === 'mouse') tool.hover = true;
    const q = pick(p[0], p[1]);
    if (!q) return;
    tool.tx = q[0]; tool.tz = q[1];
    if (e.pointerType === 'pen' && e.pressure > 0 && tool.down) tool.pressure = 0.35 + e.pressure * 1.3;
    if (!tool.down && !carry) { tool.x = q[0]; tool.z = q[1]; tool.seen = e.pointerType === 'mouse'; }
  });
  const up = e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) { endStroke(); if (e.pointerType !== 'mouse') tool.seen = false; }
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') tool.hover = false; });
  canvas.addEventListener('wheel', e => {
    if (!active) return;
    e.preventDefault();
    const z0 = cam.zoom;
    cam.zoom = clamp(cam.zoom * Math.exp(-e.deltaY * 0.0015), 1, 3);
    // zoom toward the point under the cursor
    const q = pick(e.clientX * shell.dpr, e.clientY * shell.dpr);
    if (q && cam.zoom !== z0) {
      const f = 1 - z0 / cam.zoom;
      cam.tx += (q[0] - HW - cam.tx) * f; cam.tz += (q[1] - HD - cam.tz) * f;
    }
    if (cam.zoom <= 1.001) { cam.tx = 0; cam.tz = -0.04; }
    cam.tx = clamp(cam.tx, -HW, HW); cam.tz = clamp(cam.tz, -HD, HD);
    updateCamera();
  }, { passive: false });
  canvas.addEventListener('dblclick', () => { if (active) { cam.zoom = 1; cam.tx = 0; cam.tz = -0.04; updateCamera(); } });
  addEventListener('keydown', e => {
    if (!active || e.repeat) return;
    const k = e.key.toLowerCase();
    if (k === 'q') tool.turning = -1;
    else if (k === 'e') tool.turning = 1;
    else if ('12345'.includes(k) && k.length === 1) setTool(['rake', 'fine', 'tine', 'board', 'hand'][+k - 1]);
    else if (k === '6') setAuto(!auto.on);
  });
  addEventListener('keyup', e => { const k = e.key.toLowerCase(); if ((k === 'q' && tool.turning < 0) || (k === 'e' && tool.turning > 0)) tool.turning = 0; });

  // settings
  const panel = $('#g-panel'), setBtn = $('#g-set');
  function closePanel() { panel.hidden = true; setBtn.setAttribute('aria-expanded', 'false'); }
  setBtn.addEventListener('click', e => { e.stopPropagation(); panel.hidden = !panel.hidden; setBtn.setAttribute('aria-expanded', String(!panel.hidden)); });
  panel.addEventListener('pointerdown', e => e.stopPropagation());
  panel.querySelectorAll('[data-tod]').forEach(b => b.addEventListener('click', () => setLight(b.dataset.tod)));
  panel.querySelectorAll('[data-tod]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tod === tod));
  let smoothing = null;
  $('#g-smooth').addEventListener('click', () => {
    // a long board drawn across the whole bed, left to right, levelling as it goes
    let sum = 0, n = 0;
    for (let k = 0; k < NX * NZ; k++) if (!S.mat[k]) { sum += S.h[k]; n++; }
    gardener.stop(true); gardener.damageAll();
    smoothing = { i: 0, level: sum / n };
    closePanel();
  });
  $('#g-fresh').addEventListener('click', () => { closePanel(); reseed(); });

  let helpShown = true, helpTimer = 0;
  function say(text) { $('#g-help').textContent = text; helpTimer = 6; help(true); }
  if (matchMedia('(pointer: coarse)').matches) $('#g-help').textContent = 'Press and drag to rake';
  function help(on) { if (helpShown !== on) { helpShown = on; $('#g-help').style.opacity = on ? 0.9 : 0; } }

  // ---------------- saving ----------------
  async function load() {
    try {
      const j = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!j || !j.h) return null;
      const bin = atob(j.h), u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      const ab = await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
      const h = new Int16Array(ab);
      if (h.length !== NX * NZ) return null;
      return { h, stones: j.stones || [], tod: j.tod, leaves: j.leaves || [], auto: j.auto, untidy: j.untidy };
    } catch { return null; }
  }
  let saving = false;
  async function save() {
    if (saving || typeof CompressionStream === 'undefined') return;
    saving = true; changedSinceSave = false;
    try {
      const d = S.serialize(), untidy = [...gardener.bad];   // taken together: the gardener works on while this compresses
      const ab = await new Response(new Blob([d.h.buffer]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer();
      const u = new Uint8Array(ab);
      let s = '';
      for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
      const lv = leaves.filter(l => l.landed).map(l => [+l.x.toFixed(3), +l.z.toFixed(3), +l.yaw.toFixed(2), +l.s.toFixed(3), l.col]);
      localStorage.setItem(KEY, JSON.stringify({ v: 1, h: btoa(s), stones: d.stones, tod, leaves: lv, auto: auto.on, untidy }));
    } catch (err) { console.warn('garden not saved', err); }
    saving = false;
  }
  if (saved?.leaves) for (const [x, z, yaw, s, col] of saved.leaves) leaves.push({ x, z, y: S.sample(x, z) + 0.003, yaw, s, col, tilt: 0, landed: true });
  let saveTimer = 0;
  addEventListener('pagehide', () => { if (changedSinceSave) save(); });

  // ---------------- frame ----------------
  let time = 0, slow = 0, budget = 2.4e6, steps = 24, startT = performance.now();
  function resize(w, h) {
    const scale = Math.min(1, Math.sqrt(budget / (w * h)));
    R.resize(w, h, scale);
    updateCamera();
  }
  const capA = new Float32Array(24), capB = new Float32Array(24), leafSh = new Float32Array(64), clus = new Float32Array(56);
  function frame(dt, now, dest, outgoing) {
    time += dt;
    if (!outgoing) {
      stepTool(dt);
      stepAuto(dt);
      stepLeaves(dt, time);
      stepLight(dt);
      if (smoothing) {
        const to = Math.min(NX, smoothing.i + Math.ceil(NX * dt / 2.2));
        for (let j = 0; j < NZ; j++) for (let i = smoothing.i; i < to; i++) { const k = i + j * NX; if (!S.mat[k]) S.h[k] = smoothing.level; }
        S.touch(smoothing.i - 1, 0, to + 1, NZ - 1);
        for (const L of leaves) if (L.landed && L.x * NX / W < to) L.y = S.sample(L.x, L.z) + 0.003;
        smoothing.i = to;
        if (to >= NX) { smoothing = null; changedSinceSave = true; }
      }
      sound.step(dt, time);
      if ((saveTimer += dt) > 30) { saveTimer = 0; if (changedSinceSave && !tool.down) save(); }
      if (helpShown && (helpTimer += dt) > 14) help(false);
      // keep the frame rate: fewer pixels and shadow steps if frames run long
      slow = slow * 0.95 + (dt > 0.024 ? 1 : 0) * 0.05;
      if (slow > 0.6 && budget > 0.7e6) { budget *= 0.8; steps = Math.max(14, steps - 3); slow = 0; resize(shell.w, shell.h); }
    }
    const t0 = performance.now();
    S.relax(tool.down ? 6 : 10);
    simCost = simCost * 0.9 + (performance.now() - t0) * 0.1;
    R.uploadHeights();
    if (stonesDirty) buildStones();
    // sun, with a slow drift through the afternoon: about a degree every four minutes
    const drift = Math.min(12, (performance.now() - startT) / 240000);
    const sun = sunDir(light.az + (tod === 'afternoon' ? drift : tod === 'morning' ? -drift : 0), light.el + (tod === 'afternoon' ? -drift * 0.3 : 0));
    const caps = [];
    buildTool(caps);
    if (carry) {
      const st = carry.st;
      caps.push([st.x - HW - 0.02, carry.lift + st.H * 0.4, st.z - HD, Math.min(st.rx, st.rz) * 0.85], [st.x - HW + 0.02, carry.lift + st.H * 0.4, st.z - HD, Math.min(st.rx, st.rz) * 0.85]);
    }
    const nCap = Math.min(3, caps.length / 2 | 0);
    for (let i = 0; i < nCap; i++) { capA.set(caps[i * 2], i * 4); capB.set(caps[i * 2 + 1], i * 4); }
    // leaves that shade: falling ones and those nearest the tool
    let nl = 0;
    for (const L of leaves) { if (nl >= 16) break; leafSh.set([L.x - HW, L.y + 0.002, L.z - HD, L.s * 0.8], nl * 4); nl++; }
    // dappled light through trees off to the side: their canopy sits up the sun's ray from each patch
    let nc = 0;
    for (const L of treeLeaves.length ? CLUSTERS : []) { if (nc >= 14) break; clus.set(L, nc * 4); nc++; }
    const dk = light.dappleK ?? 1;
    for (const [gx, gz] of light.dapple || []) {
      if (nc >= 14 || dk < 0.05) break;
      const t = 2.2 / Math.max(sun[1], 0.15);
      clus.set([gx + sun[0] * t, sun[1] * t, gz + sun[2] * t, 0.55 * dk], nc * 4); nc++;
    }
    buildLeaves(time);
    const cursorOn = tool.kind === 'hand' && tool.seen && (tool.hover || tool.down);
    R.draw({
      vp: cam.vp, eye: cam.eye, sun, sunCol: light.sun, sky: light.sky, gnd: light.gnd, time, steps,
      nCap, capA, capB, leafN: nl, leafSh, clusN: nc, clus,
      cursor: [tool.x - HW, tool.z - HD, carry ? 0.0 : 0.045, cursorOn && !carry ? 1 : 0],
      exposure: light.exposure,
    }, dest, shell.w, shell.h);
  }
  let simCost = 0;

  const scene = {
    id: 'garden', title: 'Zen garden',
    resize, frame,
    enter() {
      active = true;
      setTool(tool.kind);
      helpTimer = 0; help(true);
    },
    leave() {
      endStroke();
      gardener.stop(true);
      active = false;
      tool.turning = 0;
      document.body.classList.remove('g-rake', 'g-hand', 'g-carry');
      closePanel();
      if (changedSinceSave) save();
    },
    allowSwipe: () => false,
  };
  window.__garden = { S, gardener, setAuto, R, tool, cam, leaves, stones: () => stones, setTool, setLight, save, sound, pick, get simCost() { return simCost; }, dropLeaf };
  return scene;
}
