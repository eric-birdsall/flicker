// Headless checks of the fire model: node tools/simtest.js [scenario] [seconds]
const Sim = require('../scenes/fire/sim.js');
const scen = process.argv[2] || 'burning', secs = +(process.argv[3] || 120);
const sim = Sim.create();
Sim.seed(sim, scen === 'laid' || scen === 'match' || scen === 'lighter' ? 'laid' : scen === 'apart0' || scen === 'together0' ? 'empty' : 'burning');
if (scen === 'apart0' || scen === 'together0') {
  // three burning medium logs on the grate, either touching in a stack or 12 cm apart
  for (const p of sim.walls.all) p.T = 300;
  const pos = scen === 'together' ? [[0.28, 0.085, 0], [0.28, 0.175, 0], [0.28, 0.265, 0]] : [[0.1, 0.25, Math.PI / 2], [0.28, 0.25, Math.PI / 2], [0.46, 0.25, Math.PI / 2]];
  for (const [x, y, a] of pos) {
    const b = sim.addWood('medium', x, y, a);
    for (const s of b.segs) { s.Ts = 650; s.Tp = 350; s.Tc = 120; const d = s.ws * 0.8; s.ws -= d; s.ch += d * 0.25; s.mos = 0; }
  }
  for (let j = 0; j < Sim.NY; j++) for (let i = 0; i < Sim.NX; i++) sim.F.T[i + j * Sim.NX] = 700;
}
const dt = 1 / 60;
const t0 = Date.now();
function report() {
  const b = sim.bodies, wood = b.filter(x => x.kind === 'wood'), coals = b.filter(x => x.kind === 'coal');
  const maxT = Math.max(...b.flatMap(x => x.segs.map(s => s.Ts)));
  const mean = a => a.length ? a.reduce((p, q) => p + q, 0) / a.length : 0;
  const ws = wood.map(w => `${w.type[0]}:${Math.round(mean(w.segs.map(s => s.Ts)))}/${Math.round(mean(w.segs.map(s => s.Tc)))}`).join(' ');
  const F = sim.F;
  let fmax = 0, tmax = 0; for (let i = 0; i < F.T.length; i++) { if (F.T[i] > tmax) tmax = F.T[i]; if (F.f[i] > fmax) fmax = F.f[i]; }
  console.log(`t=${sim.t.toFixed(0).padStart(4)}s(${(sim.t * Sim.TS / 60).toFixed(1)}m) ${sim.stats.status.padEnd(14)} hrr=${(sim.stats.hrr / 1000).toFixed(1)}kW gasMax=${tmax.toFixed(0)} fmax=${fmax.toFixed(3)} vin=${sim.stats.draft.toFixed(3)} rad=${(sim.stats.rad / 1000).toFixed(1)}kW wall=${Math.round(mean(sim.walls.back.map(p => p.T)))} coals=${coals.length}@${Math.round(mean(coals.map(c => c.segs[0].Ts)))} maxTs=${Math.round(maxT)} wood[${ws}]`);
}
let next = 0;
const steps = Math.round(secs / dt);
for (let i = 0; i < steps; i++) {
  if (scen === 'spread' && Math.abs(sim.t - 20) < dt / 2) {
    // pull everything apart: wood to the walls, coals raked into a thin line
    const wood = sim.bodies.filter(x => x.kind === 'wood');
    wood.forEach((w, k) => { w.x = 0.05 + k * (Sim.W - 0.1) / Math.max(1, wood.length - 1); w.a = Math.PI / 2; w.y = w.L / 2 + 0.05; w.sleep = false; });
    const coals = sim.bodies.filter(x => x.kind === 'coal');
    coals.forEach((c, k) => { c.x = 0.02 + (k / coals.length) * (Sim.W - 0.04); c.y = 0.06; c.sleep = false; });
    console.log('--- spread apart ---');
  }
  if (scen === 'match' && Math.abs(sim.t - 2) < dt / 2) { const tw = sim.bodies.filter(b => b.type === 'twig').sort((a, b) => a.y - b.y)[0]; sim.strikeMatch(tw.x, tw.y - tw.r - 0.008); }
  if (scen === 'match' && sim.match && sim.t < 14) { const tw = sim.bodies.filter(b => b.type === 'twig').sort((a, b) => a.y - b.y)[0]; if (tw) { sim.match.x = tw.x; sim.match.y = tw.y - tw.r - 0.008; } }
  if (scen === 'match' && sim.match && sim.t >= 14) sim.match = null;
  if ((scen === 'apart' || scen === 'together' || scen === 'nocoals') && Math.abs(sim.t - 60) < dt / 2) {
    // after a minute of burning: rake out every coal; then either leave the wood or set each piece apart
    for (const c of sim.bodies.filter(x => x.kind === 'coal')) sim.bodies.splice(sim.bodies.indexOf(c), 1);
    const wood = sim.bodies.filter(x => x.kind === 'wood');
    if (scen === 'apart') wood.forEach((w, k) => { w.a = Math.PI / 2; w.x = 0.06 + k * 0.22; w.y = w.L / 2 + 0.045; w.vx = w.vy = w.w = 0; w.sleep = false; });
    console.log('--- coals removed' + (scen === 'apart' ? ', wood stood apart' : '') + ' ---');
  }
  if (scen === 'lighter' && Math.abs(sim.t - 2) < dt / 2) { sim.addLighter(Sim.W * 0.5, 0.06); console.log('--- firelighter placed ---'); }
  if (scen === 'feed' && Math.abs(sim.t - 30) < dt / 2) { sim.addWood('medium', Sim.W * 0.5, 0.4, 0.1); console.log('--- added medium log ---'); }
  sim.step(dt);
  sim.events.length = 0;
  if (sim.t >= next) { report(); next += secs / 24; }
}
console.log(`ms per frame: ${((Date.now() - t0) / steps).toFixed(2)}`);
