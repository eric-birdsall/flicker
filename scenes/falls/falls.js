// A small waterfall in a mossy gorge. Set a leaf on the water and watch where the current takes it, trail a
// hand through the pool, or hold one in the fall.
import { POOL, LIP } from './terrain.js';
import { createRenderer, ray, SUN } from './render.js';
import { solveCurrent, stepLeaf, wetAt, N } from './pool.js';

const CSS = `
  #w-set { right: 16px; top: 14px; width: 40px; height: 40px; display: grid; place-items: center; opacity: .75; z-index: 3; }
  #w-set svg { width: 20px; height: 20px; }
  #w-panel { right: 16px; top: 62px; width: 236px; box-sizing: border-box; padding: 14px; border-radius: 16px; background: rgb(16 22 18 / .72);
             backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); display: grid; gap: 10px; z-index: 4; }
  #w-panel[hidden] { display: none; }
  #w-panel h3 { margin: 0; font-size: 12px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; opacity: .7; }
  #w-panel .row { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
  #w-panel button { padding: 9px 8px; border-radius: 10px; font-size: 13px; }
  #w-panel button[aria-pressed="true"] { background: rgb(240 255 245 / .2); }
  #w-panel input { width: 100%; margin: 4px 0 0; accent-color: #b9d3c0; }
  #w-panel .ends { display: flex; justify-content: space-between; font-size: 12px; opacity: .75; }
  #w-help { inset: auto 0 34px; text-align: center; font-size: 15px; pointer-events: none; opacity: 0; transition: opacity 1.2s; padding: 0 72px; }
  @media (max-width: 480px) { #w-help { font-size: 14px; } #w-set { top: 62px; } #w-panel { top: 110px; } }
`;
const HTML = `
  <button id="w-set" class="ui btn" aria-label="Waterfall settings" aria-expanded="false">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/></svg>
  </button>
  <div id="w-panel" class="ui" hidden>
    <h3>Light</h3>
    <div class="row">
      <button class="btn" data-tod="morning">Morning</button>
      <button class="btn" data-tod="afternoon">Afternoon</button>
      <button class="btn" data-tod="overcast">Overcast</button>
      <button class="btn" data-tod="moon">Moonlight</button>
    </div>
    <h3><label for="w-flow">Water</label></h3>
    <div><input id="w-flow" type="range" min="0.2" max="1" step="0.01"><div class="ends"><span>Late summer</span><span>Snowmelt</span></div></div>
  </div>
  <div id="w-help" class="ui">Tap the water to let a leaf fall · hold your hand in the waterfall</div>
`;

// linear light; the sun keeps its place in the sky because the gorge's shadows are worked out once
const LIGHTS = {
  morning:   { sun: [3.5, 2.75, 1.75], sky: [0.30, 0.40, 0.44], haze: 1.0, exposure: 1.0, night: 0 },
  afternoon: { sun: [4.0, 3.45, 2.45], sky: [0.46, 0.55, 0.54], haze: 0.4, exposure: 0.85, night: 0 },
  overcast:  { sun: [0.22, 0.23, 0.23], sky: [0.95, 1.04, 1.04], haze: 1.5, exposure: 0.82, night: 0 },
  moon:      { sun: [0.30, 0.38, 0.52], sky: [0.035, 0.05, 0.075], haze: 0.9, exposure: 2.5, night: 1 },
};
const KEY = 'flicker.falls.v1';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ferns, grass and hanging moss where the survey of the rock found something to grow on; then the leafy
// edges of the wood, which stand outside the survey
function plant(sv) {
  let seed = 4242; const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  const out = [];
  const frond = (x, y, z, len, yaw, pitch, bend, kind, sh, ao) => out.push(x, y, z, len, yaw, pitch, Math.max(bend, 0.05), kind, rnd(), sh, ao, rnd());
  const at = () => {
    const k = (Math.floor(rnd() * sv.w) + Math.floor(rnd() * sv.h) * sv.w) * 4;
    return { x: sv.pos[k], y: sv.pos[k + 1], z: sv.pos[k + 2], m: sv.pos[k + 3], nx: sv.nor[k], ny: sv.nor[k + 1], nz: sv.nor[k + 2], w: sv.nor[k + 3], t: sv.ext[k], sh: sv.ext[k + 1], ao: sv.ext[k + 2] };
  };
  // even spacing over the rock rather than over the picture: far points count for more pixels' worth of ground
  const fair = p => rnd() < (p.t / 14) ** 2;
  const inFall = p => Math.abs(p.x) < 1.15 && p.z < 2.4;
  for (let n = 0, tries = 0; n < 250 && tries < 60000; tries++) {
    const p = at(); if (p.y < 0.22 || p.w > 1.5 || p.m < 0.35 || p.ny < 0.25 || inFall(p) || !fair(p)) continue;
    n++;
    const face = Math.atan2(p.nz, p.nx), steep = 1 - p.ny, size = (0.22 + 0.42 * rnd() ** 2) * (p.z > 3 ? 1.15 : 1), c = 6 + Math.floor(rnd() * 6);
    for (let i = 0; i < c; i++) {
      const yaw = steep > 0.4 ? face + (rnd() - 0.5) * 2.6 : i / c * 6.283 + rnd() * 0.7;
      frond(p.x, p.y - 0.01, p.z, size * (0.7 + 0.5 * rnd()), yaw, 1.15 - 0.5 * rnd() - steep * 0.4, 1.3 + 0.9 * rnd(), 0, p.sh, Math.max(0.35, p.ao));
    }
  }
  for (let n = 0, tries = 0; n < 420 && tries < 60000; tries++) {
    const p = at(); if (p.y < 0.12 || p.w > 1.5 || p.ny < 0.45 || inFall(p) || !fair(p)) continue;
    n++; const c = 4 + Math.floor(rnd() * 6);
    for (let i = 0; i < c; i++) frond(p.x + (rnd() - 0.5) * 0.07, p.y - 0.01, p.z + (rnd() - 0.5) * 0.07, 0.1 + 0.2 * rnd(), rnd() * 6.283, 1.45 - 0.5 * rnd(), 0.5 + rnd(), 1, p.sh, Math.max(0.35, p.ao));
  }
  for (let n = 0, tries = 0; n < 700 && tries < 60000; tries++) {
    const p = at(); if (p.y < 0.7 || p.w > 1.5 || p.ny > 0.35 || p.ny < -0.5 || inFall(p) || p.z > 3.5 || !fair(p)) continue;
    n++; frond(p.x + p.nx * 0.03, p.y, p.z + p.nz * 0.03, 0.12 + 0.38 * rnd() ** 2, Math.atan2(p.nz, p.nx), -0.9, 0.5, 3, p.sh, Math.max(0.3, p.ao));
  }
  // bushes along the rim
  for (let n = 0; n < 150; n++) {
    const x = (rnd() - 0.5) * 17, side = Math.abs(x); if (side < 1.5) continue;
    const z = side < 4 ? -0.9 - rnd() * 2.2 : -0.6 + (side - 4) * 0.5 - rnd() * 2, y = LIP + 0.35 + rnd() * 1.5 + side * 0.05, s = 0.5 + rnd() * 0.5;
    for (let i = 0; i < 11; i++) frond(x + (rnd() - 0.5) * 0.5, y + (rnd() - 0.5) * 0.4, z + (rnd() - 0.5) * 0.5, s, rnd() * 6.283, 1.0 - 1.1 * rnd(), 0.4 + 1.1 * rnd(), 2, 0.25 + 0.75 * rnd(), 0.45 + 0.45 * rnd());
  }
  // branches reaching in over the water from both sides
  for (const [sx, n0] of [[-1, 10], [1, 8]]) for (let n = 0; n < n0; n++) {
    let x = sx * (6.3 + rnd() * 0.8), y = 4.6 + rnd() * 2.4, z = 2.2 + rnd() * 3.4;
    const dx = -sx * (0.20 + 0.07 * rnd()), dy = 0.05 - 0.09 * rnd(), dz = (rnd() - 0.5) * 0.12, steps = 7 + Math.floor(rnd() * 7);
    for (let k = 0; k < steps; k++) {
      x += dx; y += dy - k * 0.006; z += dz;
      for (let i = 0; i < 5; i++) frond(x, y, z, 0.32 + 0.3 * rnd(), Math.atan2(dz + (rnd() - 0.5) * 0.5, dx) + (rnd() - 0.5) * 2.2, 0.35 - 0.8 * rnd(), 0.3 + 0.7 * rnd(), 2, 0.3 + 0.7 * rnd(), 0.4 + 0.4 * rnd());
    }
  }
  return new Float32Array(out);
}

export async function createFallsScene(shell) {
  const { gl, canvas } = shell;
  shell.addStyle(CSS);
  const ui = document.createElement('div');
  ui.className = 'scene-ui'; ui.dataset.scene = 'falls'; ui.hidden = true; ui.innerHTML = HTML;
  shell.root.appendChild(ui);
  const $ = sel => ui.querySelector(sel);
  let active = false, saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch {}
  let tod = LIGHTS[saved.tod] ? saved.tod : 'morning', flowWant = clamp(+saved.flow || 0.68, 0.2, 1), flow = flowWant;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ tod, flow: flowWant })); } catch {} };

  const R = createRenderer(gl);
  const F = solveCurrent(R.bed, R.BM);
  R.setCurrent(F.vel, N);
  R.setFronds(plant(R.survey));
  const L = structuredClone(LIGHTS[tod]);

  // ---------------- leaves ----------------
  const leaves = [], MAX = 26;
  function dropLeaf(x, z, y = 1.5) {
    if (leaves.length >= MAX) leaves[0].fade = Math.min(leaves[0].fade, 1);
    leaves.push({ x, y, z, vx: 0, vz: 0, yaw: Math.random() * 6.28, spin: (Math.random() - 0.5) * 3, tilt: 0.5, ph: Math.random() * 6.28, age: 0, s: 0.055 + Math.random() * 0.03, hue: Math.random(), fade: 1e9, afloat: false });
  }
  for (const [x, z] of [[-1.6, 3.3], [1.9, 3.9], [0.9, 4.9]]) if (wetAt(F, x, z)) dropLeaf(x, z, 0.02);
  let nextLeaf = 25, tap = [0, 0, 1, 0];
  function stepLeaves(dt) {
    if ((nextLeaf -= dt) < 0) { nextLeaf = 30 + Math.random() * 50; dropLeaf((Math.random() - 0.5) * 4, 2.6 + Math.random() * 2.5, 5.5); }
    for (const l of leaves) {
      stepLeaf(F, l, dt, time, flow);
      if (l.landed) { l.landed = false; tap = [l.x, l.z, 0.09, -0.22]; sound.plip(0.35); }
      if (l.fade > 1 && (l.z > POOL.z0 + POOL.size - 3.5 || (l.dry && l.age > 25) || l.age > 400)) l.fade = 1;
      if (l.fade <= 1) l.fade -= dt / 1.5;
    }
    for (let i = leaves.length; i--;) if (leaves[i].fade <= 0) leaves.splice(i, 1);
    const d = new Float32Array(leaves.length * 8);
    leaves.forEach((l, i) => d.set([l.x, l.y, l.z, l.s, l.yaw, l.tilt, l.hue, clamp(l.fade, 0, 1)], i * 8));
    R.setLeaves(d);
  }

  // ---------------- sound ----------------
  const sound = (() => {
    const A = shell.audio;
    let bus, built = false, bodyF, nextBub = 0, nextBird = 6, nextChirp = 0, panL, panR;
    function build() {
      built = true; const ac = A.ctx; bus = A.bus('falls');
      const filt = (type, f, q = 0.7) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
      const gain = v => { const g = ac.createGain(); g.gain.value = v; return g; };
      const pan = v => { const p = ac.createStereoPanner(); p.pan.value = v; p.connect(bus); return p; };
      panL = pan(-0.55); panR = pan(0.55);
      // three bands, each from two unrelated stretches of noise so the sound has width
      bodyF = [];
      for (const p of [panL, panR]) {
        const src = (buf, off, chain, out) => { let n = A.loop(buf, null, off); for (const c of chain) n = n.connect(c); const g = gain(0); n.connect(g); g.connect(p); out.push(g); };
        const o = p === panL ? 0.4 : 3.1;
        src(A.brown, o, [filt('lowpass', 190)], R1);
        const bf = filt('lowpass', 1100, 0.4); bodyF.push(bf);
        src(A.white, o + 0.7, [filt('highpass', 220, 0.4), bf, filt('peaking', 520, 0.8)], B1);
        src(A.white, o + 1.9, [filt('highpass', 2600, 0.5), filt('lowpass', 7500, 0.5)], H1);
      }
    }
    const R1 = [], B1 = [], H1 = [];
    const set = (gs, v, t, tc) => gs.forEach((g, i) => g.gain.setTargetAtTime(v * (1 + 0.14 * Math.sin(time * (0.5 + i * 0.17) + i * 2)), t, tc));
    function plip(v = 1) {
      if (!built || !A.on || !active) return;
      const f = 650 + Math.random() * 700; A.tone(bus, A.ctx.currentTime + 0.01, f, 0.035 * v, 0.09, 0.004, f * 1.7);
    }
    // a thrush-like phrase: a few clear notes, each with a quick flourish
    function bird(t) {
      const p = A.ctx.createStereoPanner(); p.pan.value = Math.random() * 1.6 - 0.8; const lp = A.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200;
      p.connect(lp).connect(bus); const base = 2100 + Math.random() * 900, n = 3 + Math.floor(Math.random() * 3), amp = 0.006 + Math.random() * 0.007;
      for (let i = 0; i < n; i++) {
        const f = base * [1, 1.125, 1.25, 1.5, 0.84][Math.floor(Math.random() * 5)], d = 0.12 + Math.random() * 0.14;
        A.tone(p, t, f, amp, d, 0.02, f * (0.94 + Math.random() * 0.14));
        for (let k = 0; k < 4; k++) A.tone(p, t + d + k * 0.035, f * (k % 2 ? 1.3 : 1.12), amp * 0.4, 0.05, 0.008);
        t += d + 0.2 + Math.random() * 0.16;
      }
    }
    function step(dt) {
      if (!A.ctx) return; if (!built) build();
      const t = A.ctx.currentTime, f = flow, part = hand.fall ? 0.82 : 1;
      set(R1, (0.10 + 0.34 * f * f) * part, t, 0.5); set(B1, (0.018 + 0.05 * f) * part, t, 0.4); set(H1, 0.008 + 0.014 * f, t, 0.4);
      bodyF.forEach(b => b.frequency.setTargetAtTime(800 + 900 * f, t, 0.5));
      if (!A.on || !active) return;
      if ((nextBub -= dt) < 0) {                            // single drops and bubbles close by
        nextBub = 0.04 + Math.random() * 0.22; const q = 420 + Math.random() * 1300;
        A.tone(Math.random() < 0.5 ? panL : panR, t, q, 0.004 + Math.random() * 0.010, 0.04 + Math.random() * 0.05, 0.003, q * (1.25 + Math.random() * 0.5));
      }
      if (tod === 'moon') {
        if ((nextChirp -= dt) < 0) { nextChirp = 0.9 + Math.random() * 0.5; for (let k = 0; k < 3; k++) A.tone(panR, t + k * 0.055, 4300, 0.0035, 0.04, 0.01); }
      } else if ((nextBird -= dt) < 0) { nextBird = (tod === 'overcast' ? 25 : 11) + Math.random() * 22; bird(t + 0.05); }
    }
    return { step, plip };
  })();

  // ---------------- hands ----------------
  const hand = { id: null, fall: null, pool: null, x: 0, z: 0, push: 0, moved: 0, t: 0 };
  function pick(e) {
    const c = R.cam, d = ray(c, e.clientX / innerWidth, 1 - e.clientY / innerHeight);
    // the falling water: a curtain whose depth follows the arc of the drop
    let fall = null, z = 0.4;
    for (let i = 0; i < 4; i++) {
      const t = (z - c.eye[2]) / d[2], x = c.eye[0] + d[0] * t, y = c.eye[1] + d[1] * t;
      if (Math.abs(x) > 1.0 || y < 0.35 || y > LIP - 0.2) { fall = null; break; }
      z = -0.75 + (0.8 + 0.75 * flow) * Math.sqrt(2 * Math.max(LIP - 0.3 - y, 0) / 9.81); fall = [x, y, z];
    }
    let pool = null;
    if (d[1] < 0) { const t = -c.eye[1] / d[1], x = c.eye[0] + d[0] * t, zz = c.eye[2] + d[2] * t; if (wetAt(F, x, zz)) pool = [x, zz]; }
    return { fall, pool };
  }
  canvas.addEventListener('pointerdown', e => {
    if (!active || hand.id !== null) return;
    closePanel(); help(false);
    const p = pick(e); hand.id = e.pointerId; hand.t = performance.now(); hand.moved = 0; hand.x = e.clientX; hand.y = e.clientY;
    hand.fall = p.fall; hand.pool = p.fall ? null : p.pool; hand.push = 0;
    try { canvas.setPointerCapture(e.pointerId); } catch {}
  });
  canvas.addEventListener('pointermove', e => {
    if (!active || e.pointerId !== hand.id) return;
    const p = pick(e), d = Math.hypot(e.clientX - hand.x, e.clientY - hand.y);
    hand.moved += d; hand.x = e.clientX; hand.y = e.clientY;
    if (hand.fall) hand.fall = p.fall || hand.fall;
    else if (p.pool) { hand.pool = p.pool; hand.push = Math.min(1, hand.push + d * 0.05); }
  });
  const lift = e => {
    if (e.pointerId !== hand.id) return;
    if (active && e.type === 'pointerup' && hand.pool && hand.moved < 10 && performance.now() - hand.t < 450) dropLeaf(hand.pool[0], hand.pool[1], 1.3);
    hand.id = null; hand.fall = hand.pool = null;
  };
  canvas.addEventListener('pointerup', lift); canvas.addEventListener('pointercancel', lift);

  // ---------------- settings ----------------
  const panel = $('#w-panel'), setBtn = $('#w-set');
  function closePanel() { panel.hidden = true; setBtn.setAttribute('aria-expanded', 'false'); }
  setBtn.addEventListener('click', e => { e.stopPropagation(); panel.hidden = !panel.hidden; setBtn.setAttribute('aria-expanded', String(!panel.hidden)); });
  function setLight(k) { tod = k; panel.querySelectorAll('[data-tod]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tod === k)); save(); }
  panel.querySelectorAll('[data-tod]').forEach(b => b.addEventListener('click', () => setLight(b.dataset.tod)));
  setLight(tod);
  $('#w-flow').value = flowWant;
  $('#w-flow').addEventListener('input', e => { flowWant = +e.target.value; save(); });
  addEventListener('keydown', e => { if (active && e.key === 'Escape') closePanel(); });
  let helpT = 0;
  const help = on => { $('#w-help').style.opacity = on ? 0.9 : 0; helpT = on ? 12 : 0; };

  // ---------------- frame ----------------
  let time = 40, budget = 2.6e6, slow = 0, clear = 0, cost = 0;
  const resize = (w, h) => R.resize(w, h, Math.min(1, Math.sqrt(budget / (w * h))));
  function frame(dt, now, dest, outgoing) {
    time += dt;
    const k = 1 - Math.exp(-dt * 1.1), to = LIGHTS[tod];
    for (const n of ['sun', 'sky']) for (let i = 0; i < 3; i++) L[n][i] += (to[n][i] - L[n][i]) * k;
    for (const n of ['haze', 'exposure', 'night']) L[n] += (to[n] - L[n]) * k;
    flow += clamp(flowWant - flow, -dt * 0.35, dt * 0.35);
    if (R.pending) R.bakeSome(R.ready < 1 ? 3 : 1);
    clear = R.ready < 1 ? 0 : Math.min(1, clear + dt / 2.2);   // the mist lifts once the gorge has been seen
    if (!outgoing) { stepLeaves(dt); sound.step(dt); if (helpT > 0 && (helpT -= dt) <= 0) help(false); }
    hand.push *= Math.exp(-dt * 3);
    const V = {
      time, flow, sunCol: L.sun, sky: L.sky, haze: L.haze, exposure: L.exposure, night: L.night,
      clear: clear * clear * (3 - 2 * clear), veil: L.sky.map((c, i) => c * 0.5 + L.sun[i] * 0.03),
      hand: hand.pool && hand.id !== null ? [hand.pool[0], hand.pool[1], 0.13, -(1.5 + 9 * hand.push)] : [0, 0, 1, 0],
      handFall: hand.fall ? [hand.fall[0], hand.fall[1], hand.fall[2] + 0.2, 0.42] : [0, 0, 0, 0], tap,
    };
    if (R.simulate(V, Math.max(dt, 0.001))) tap = [0, 0, 1, 0];
    // frames that run long may only mean a 30 Hz screen: time one before giving up any pixels
    const probe = !R.pending && !outgoing && slow > 0.6 && budget > 0.6e6;
    if (probe) R.finish();
    const t0 = performance.now();
    R.draw(V, dest, shell.w, shell.h);
    if (!R.pending && !outgoing) {
      slow = slow * 0.97 + (dt > 0.026 ? 0.03 : 0);
      if (probe) {
        R.finish(); cost = performance.now() - t0; slow = -0.6;
        if (cost > 13) { budget = Math.min(budget, shell.w * shell.h) * 0.7; clear = 0; resize(shell.w, shell.h); }
      }
    }
  }

  window.__falls = { R, F, leaves, dropLeaf, setLight, hand, setFlow(v) { flowWant = flow = v; }, SUN, get budget() { return budget; }, get cost() { return cost; } };
  return {
    id: 'falls', title: 'Waterfall', resize, frame,
    enter() { active = true; help(true); },
    leave() { active = false; hand.id = null; hand.fall = hand.pool = null; closePanel(); help(false); },
    allowSwipe: () => false,
  };
}
