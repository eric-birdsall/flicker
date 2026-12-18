// One audio graph for every scene: a master gain behind a gentle compressor, and a bus per scene that the
// shell fades in and out when scenes change. Started by the first tap (browsers require a gesture).

export function createAudio() {
  const A = {
    ctx: null, master: null, white: null, brown: null, on: false, userOff: false,
    buses: {}, levels: {},
  };

  function build() {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    A.ctx = ac;
    const sr = ac.sampleRate, len = sr * 6;
    A.white = ac.createBuffer(1, len, sr);
    A.brown = ac.createBuffer(1, len, sr);
    const w = A.white.getChannelData(0), b = A.brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { w[i] = Math.random() * 2 - 1; last = (last + 0.02 * w[i]) / 1.02; b[i] = last * 3.5; }
    for (let i = 0; i < 2000; i++) { const k = i / 2000; b[i] *= k; b[len - 1 - i] *= k; }
    A.master = ac.createGain(); A.master.gain.value = 0;
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    A.master.connect(comp).connect(ac.destination);
  }

  // a scene's own output, faded by the shell
  A.bus = (name) => {
    if (!A.ctx) return null;
    if (!A.buses[name]) {
      const g = A.ctx.createGain();
      g.gain.value = A.levels[name] ?? 0;
      g.connect(A.master);
      A.buses[name] = g;
    }
    return A.buses[name];
  };
  A.setLevel = (name, v, tc = 0.4) => {
    A.levels[name] = v;
    const g = A.buses[name];
    if (g) g.gain.setTargetAtTime(v, A.ctx.currentTime, tc);
  };

  A.listeners = [];
  A.set = async (want) => {
    if (!A.ctx) build();
    A.on = want;
    A.listeners.forEach(f => f(want));
    if (want) { await A.ctx.resume(); A.master.gain.setTargetAtTime(1, A.ctx.currentTime, 0.4); }
    else A.master.gain.setTargetAtTime(0, A.ctx.currentTime, 0.15);
  };
  // the first tap anywhere turns sound on, unless the listener turned it off themselves
  A.start = () => { if (!A.on && !A.userOff) A.set(true); };
  A.toggle = () => { A.userOff = A.on; A.set(!A.on); };

  // small synthesis helpers shared by scenes
  A.burst = (dest, when, f, q, amp, dur, attack = 0.0012) => {
    const ac = A.ctx;
    const src = ac.createBufferSource(); src.buffer = A.white;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
    const g = ac.createGain();
    g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(amp, when + attack); g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    src.connect(bp).connect(g).connect(dest);
    src.start(when, Math.random() * 5.5, dur + 0.03);
  };
  A.tone = (dest, when, f, amp, dur, attack = 0.002, f1 = 0) => {
    const ac = A.ctx;
    const o = ac.createOscillator(); o.frequency.setValueAtTime(f, when);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, when + dur);
    const g = ac.createGain(); g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(amp, when + attack); g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g).connect(dest); o.start(when); o.stop(when + dur + 0.05);
  };
  A.loop = (buf, dest, offset = Math.random() * 5) => {
    const s = A.ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(0, offset);
    if (dest) s.connect(dest);
    return s;
  };
  return A;
}
