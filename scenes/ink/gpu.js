// The paper model on the GPU: the same rules as paper.js, as fragment-shader passes over float
// textures. Constants come from paper.js, so the two cannot drift apart.
//
// Textures (one texel per 0.5 mm cell):
//   state  RGBA32F  s, w, ps, pw                (two: exchange writes 1 from 0, flow writes 0 from 1)
//   fixed  RGBA32F  pf in r                     (ping-pong across exchange passes)
//   fib    RGBA32F  cap, kx, ky, thr; fib2 RGBA32F h
//   near   RGBA32F  how much dry paper lies nearby, at 1/4 resolution, blurred
//   dep    RGBA16F  water and carbon laid by the brush since the last step (blended)
//   view   RGBA8    what the renderer samples: ink, wetness, surface film, fibre height (mipmapped)
import { compile, fullscreen } from '../../core/gl.js';
import { K, EPS, PAPERS, SIM_DT, makeFibres, stampNorm, trapAt } from './paper.js';

void trapAt;
const f = v => (Number.isInteger(v) ? v.toFixed(1) : String(v));
const CONSTS = `
const float EPS = ${f(EPS)};
const float FLOW_W = ${f(K.flowW)}, FLOW_S = ${f(K.flowS)}, PIN_S = ${f(K.pinS)};
const float MOBILITY = ${f(K.mobility)}, GLUE_MOB = ${f(K.glueMob)}, GLUE_W = ${f(K.glueW)};
const float BIND = ${f(K.bind)}, GLUE_BIND = ${f(K.glueBind)}, TRAP = ${f(K.trap)};
const float DIFF_W = ${f(K.diffW)}, DIFF_S = ${f(K.diffS)};
const float EDGE_EVAP = ${f(K.edgeEvap)}, NEAR_EVAP = ${f(K.nearEvap)};
const int NEAR_CELL = ${K.nearCell};
float trapAt(float sat){ float e = clamp((0.45 - sat) / 0.35, 0.0, 1.0); return e * e * (3.0 - 2.0 * e); }
`;
const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
` + CONSTS;
const VS = `#version 300 es
in vec2 a; void main(){ gl_Position = vec4(a, 0.0, 1.0); }`;

// pass 1: soak, evaporate, drain into the felt, bind
const FS_EXCHANGE = HEAD + `
uniform sampler2D uState, uFixed, uFib, uNear, uDep;
uniform ivec2 uSize;
uniform float uDt, uAbsorb, uFilter, uEvapW, uEvapS, uDrain, uAddDep;
layout(location = 0) out vec4 oState;
layout(location = 1) out vec4 oFixed;
bool wetAt(ivec2 p){ vec4 v = texelFetch(uState, p, 0); if (uAddDep > 0.5) v.x += texelFetch(uDep, p, 0).x; return v.x + v.y > EPS; }
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 v = texelFetch(uState, p, 0);
  float pf = texelFetch(uFixed, p, 0).r;
  if (uAddDep > 0.5) { vec4 d = texelFetch(uDep, p, 0); v.x += d.x; v.z += d.y; }
  float S = v.x, Wt = v.y, PS = v.z, PW = v.w;
  if (S + Wt + PS + PW == 0.0) { oState = vec4(0.0); oFixed = vec4(pf, 0.0, 0.0, 0.0); return; }
  float cap = texelFetch(uFib, p, 0).r;
  float dry = 0.0;
  if (S + Wt > EPS) {
    if (p.x > 0 && !wetAt(p - ivec2(1, 0))) dry += 1.0;
    if (p.x < uSize.x - 1 && !wetAt(p + ivec2(1, 0))) dry += 1.0;
    if (p.y > 0 && !wetAt(p - ivec2(0, 1))) dry += 1.0;
    if (p.y < uSize.y - 1 && !wetAt(p + ivec2(0, 1))) dry += 1.0;
  }
  float edge = 1.0 + EDGE_EVAP * dry / 4.0 + NEAR_EVAP * texelFetch(uNear, p / NEAR_CELL, 0).r;
  float q = min(S, uAbsorb * max(0.0, cap - Wt) * uDt);
  float pq = S > 0.0 ? q * (PS / S) * (1.0 - uFilter) : 0.0;
  S -= q; PS -= pq; Wt += q; PW += pq;
  float es = min(S, uEvapS * edge * uDt);
  S -= es;
  float ew = min(Wt, uEvapW * edge * (Wt / cap) * uDt);
  float dr = min(Wt - ew, uDrain * Wt * uDt);
  Wt -= ew + dr;
  if (S < 1e-4) { pf += PS; PS = 0.0; S = 0.0; }
  float c = Wt > 1e-6 ? PW / Wt : 0.0, sat = Wt / cap;
  float bind = min(PW, BIND * (1.0 + GLUE_BIND * c) * (1.0 + TRAP * trapAt(sat)) * PW * uDt);
  PW -= bind; pf += bind;
  if (Wt < EPS) { pf += PW; PW = 0.0; }
  if (Wt < 1e-4) Wt = 0.0;
  oState = vec4(S, Wt, PS, PW);
  oFixed = vec4(pf, 0.0, 0.0, 0.0);
}`;

// pass 2: capillary flow and the surface film, pair by pair, the same from both sides
const FS_FLOW = HEAD + `
uniform sampler2D uState, uFib;
uniform ivec2 uSize;
uniform float uDt;
out vec4 oState;
void pairFlow(vec4 a, vec4 fa, vec4 b, vec4 fb, float k, inout vec4 acc){
  float si = a.y / fa.x, sn = b.y / fb.x, d = si - sn;
  float fw = 0.0, fp = 0.0;
  if (d > 0.0 ? (b.y > EPS || si > fb.w) : (a.y > EPS || sn > fa.w)) {
    vec4 up = d > 0.0 ? a : b;
    float c = up.y > 1e-6 ? up.w / up.y : 0.0;
    fw = FLOW_W * k * uDt * min(fa.x, fb.x) * d / (1.0 + GLUE_W * c);
    fp = fw * c * MOBILITY / (1.0 + GLUE_MOB * c);
  }
  if (a.y > EPS && b.y > EPS) {
    float ci = a.w / a.y, cn = b.w / b.y;
    fp += DIFF_W * k * uDt * (ci - cn) * min(a.y, b.y) / (1.0 + GLUE_W * 0.5 * (ci + cn));
  }
  float fs = 0.0, fps = 0.0;
  float ds = a.x - b.x;
  if (ds > 0.0 ? (b.x > 1e-4 || a.x > PIN_S) : (a.x > 1e-4 || b.x > PIN_S)) {
    vec4 up = ds > 0.0 ? a : b;
    fs = FLOW_S * uDt * ds * 0.5;
    fps = up.x > 1e-6 ? fs * up.z / up.x : 0.0;
  }
  if (a.x > 1e-4 && b.x > 1e-4) {
    float ci = a.z / a.x, cn = b.z / b.x;
    fps += DIFF_S * uDt * (ci - cn) * min(a.x, b.x) / (1.0 + GLUE_W * 0.5 * (ci + cn));
  }
  acc += vec4(fs, fw, fps, fp);
}
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 a = texelFetch(uState, p, 0), fa = texelFetch(uFib, p, 0);
  vec4 acc = vec4(0.0);
  if (p.x > 0)            { ivec2 q = p - ivec2(1, 0); vec4 fb = texelFetch(uFib, q, 0); pairFlow(a, fa, texelFetch(uState, q, 0), fb, 0.5 * (fa.y + fb.y), acc); }
  if (p.x < uSize.x - 1)  { ivec2 q = p + ivec2(1, 0); vec4 fb = texelFetch(uFib, q, 0); pairFlow(a, fa, texelFetch(uState, q, 0), fb, 0.5 * (fa.y + fb.y), acc); }
  if (p.y > 0)            { ivec2 q = p - ivec2(0, 1); vec4 fb = texelFetch(uFib, q, 0); pairFlow(a, fa, texelFetch(uState, q, 0), fb, 0.5 * (fa.z + fb.z), acc); }
  if (p.y < uSize.y - 1)  { ivec2 q = p + ivec2(0, 1); vec4 fb = texelFetch(uFib, q, 0); pairFlow(a, fa, texelFetch(uState, q, 0), fb, 0.5 * (fa.z + fb.z), acc); }
  oState = a - acc;
}`;

// the dryness field: share of dry cells in each 4 × 4 block, then a 3 × 3 blur
const FS_NEAR = HEAD + `
uniform sampler2D uState, uDep;
uniform ivec2 uSize;
uniform float uAddDep;
out vec4 o;
void main(){
  ivec2 P = ivec2(gl_FragCoord.xy) * NEAR_CELL;
  float d = 0.0, n = 0.0;
  for (int j = 0; j < NEAR_CELL; j++) for (int i = 0; i < NEAR_CELL; i++) {
    ivec2 p = P + ivec2(i, j);
    if (p.x >= uSize.x || p.y >= uSize.y) continue;
    vec4 v = texelFetch(uState, p, 0);
    if (uAddDep > 0.5) v.x += texelFetch(uDep, p, 0).x;
    d += v.x + v.y > EPS ? 0.0 : 1.0; n += 1.0;
  }
  o = vec4(d / n, 0.0, 0.0, 0.0);
}`;
const FS_BLUR = HEAD + `
uniform sampler2D uSrc;
uniform ivec2 uSize;
out vec4 o;
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy);
  float s = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) s += texelFetch(uSrc, clamp(p + ivec2(i, j), ivec2(0), uSize - 1), 0).r;
  o = vec4(s / 9.0, 0.0, 0.0, 0.0);
}`;

// the brush's stamps: one quad each, weighted as paper.stamp weights them
const VS_STAMP = `#version 300 es
in vec4 aA;   // x, y, r, water
in vec4 aB;   // carbon, reach, norm, -
uniform vec2 uSize;
out vec4 vA; out vec4 vB;
void main(){
  vec2 c[6] = vec2[6](vec2(-1,-1), vec2(1,-1), vec2(1,1), vec2(-1,-1), vec2(1,1), vec2(-1,1));
  vec2 q = aA.xy + c[gl_VertexID] * (aA.z + 1.0);
  vA = aA; vB = aB;
  gl_Position = vec4(q / uSize * 2.0 - 1.0, 0.0, 1.0);
}`;
const FS_STAMP = HEAD + `
in vec4 vA; in vec4 vB;
uniform sampler2D uFib2;
out vec4 o;
void main(){
  vec2 d = gl_FragCoord.xy - vA.xy;
  float q = 1.0 - dot(d, d) / (vA.z * vA.z);
  if (q <= 0.0) discard;
  float h = texelFetch(uFib2, ivec2(gl_FragCoord.xy), 0).r;
  float e = clamp((h - (1.0 - vB.y)) / 0.12 + 0.5, 0.0, 1.0);
  float k = sqrt(q) / vB.z * e * e * (3.0 - 2.0 * e);
  o = vec4(vA.w * k, vB.x * k, 0.0, 0.0);
}`;

// what the renderer samples
const FS_VIEW = HEAD + `
uniform sampler2D uState, uFixed, uFib, uFib2;
out vec4 o;
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 v = texelFetch(uState, p, 0);
  float ink = v.z + v.w + texelFetch(uFixed, p, 0).r;
  float cap = texelFetch(uFib, p, 0).r;
  o = vec4(1.0 - exp(-8.0 * ink), clamp(v.y / cap, 0.0, 1.0), clamp(v.x / 1.5, 0.0, 1.0), texelFetch(uFib2, p, 0).r);
}`;

function floatTex(gl, w, h, data = null, internal = gl.RGBA32F, type = gl.FLOAT) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, gl.RGBA, type, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
function fbo(gl, ...texs) {
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  texs.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
  gl.drawBuffers(texs.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return fb;
}

const programCache = new WeakMap();   // per GL context
function progs(gl) {
  if (programCache.has(gl)) return programCache.get(gl);
  const programs = {
    ex: compile(gl, VS, FS_EXCHANGE, ['a']),
    flow: compile(gl, VS, FS_FLOW, ['a']),
    near: compile(gl, VS, FS_NEAR, ['a']),
    blur: compile(gl, VS, FS_BLUR, ['a']),
    stamp: compile(gl, VS_STAMP, FS_STAMP, ['aA', 'aB']),
    view: compile(gl, VS, FS_VIEW, ['a']),
  };
  programCache.set(gl, programs);
  return programs;
}

// fibres: from makeFibres, or passed in (the parity check shares them with the CPU model)
export function createGpuPaper(gl, W, H, { kind = 'half', seed = 7, fibres = null } = {}) {
  gl.getExtension('EXT_color_buffer_float');
  const Pg = progs(gl);
  const F = fibres || makeFibres(W, H, kind, seed);
  const P = PAPERS[F.kind];
  const N = W * H;
  const fib = new Float32Array(N * 4), fib2 = new Float32Array(N * 4);
  for (let o = 0; o < N; o++) { fib[o * 4] = F.cap[o]; fib[o * 4 + 1] = F.kx[o]; fib[o * 4 + 2] = F.ky[o]; fib[o * 4 + 3] = F.thr[o]; fib2[o * 4] = F.h[o]; }
  const T = {
    fib: floatTex(gl, W, H, fib), fib2: floatTex(gl, W, H, fib2),
    state: [floatTex(gl, W, H), floatTex(gl, W, H)],
    fixed: [floatTex(gl, W, H), floatTex(gl, W, H)],
    dep: floatTex(gl, W, H, null, gl.RGBA16F, gl.HALF_FLOAT),
  };
  const NW = Math.ceil(W / K.nearCell), NH = Math.ceil(H / K.nearCell);
  T.near = [floatTex(gl, NW, NH), floatTex(gl, NW, NH)];
  // the view texture: 8-bit, linear and mipmapped, for drawing the sheet at any size
  T.view = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, T.view);
  gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(W, H))) + 1, gl.RGBA8, W, H);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  const FB = {
    ex: [fbo(gl, T.state[1], T.fixed[1]), fbo(gl, T.state[1], T.fixed[0])],   // reading fixed[0] / fixed[1]
    flow: fbo(gl, T.state[0]),
    near: [fbo(gl, T.near[0]), fbo(gl, T.near[1])],
    dep: fbo(gl, T.dep),
    view: fbo(gl, T.view),
    clear: [fbo(gl, T.state[0]), fbo(gl, T.state[1]), fbo(gl, T.fixed[0]), fbo(gl, T.fixed[1])],
  };
  let pfi = 0, steps = 0, depPending = false;

  // stamps: instanced quads
  const stampVao = gl.createVertexArray(), stampBuf = gl.createBuffer();
  gl.bindVertexArray(stampVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, stampBuf);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(0, 1);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(1, 1);
  gl.bindVertexArray(null);

  const bindTex = (prog, name, tex, unit) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(prog.U[name], unit); };
  const pass = (fb, w, h) => { gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, w, h); fullscreen(gl); };

  const G = {
    W, H, kind: F.kind, fibres: F, P,
    get tex() { return T.view; },
    // brush stamps, as brush.move returns them: x, y, r, water, carbon, reach (6 numbers each)
    stamps(list) {
      if (!list.length) return;
      const n = list.length / 6, d = new Float32Array(n * 8);
      for (let k = 0; k < n; k++) {
        const s = k * 6, o = k * 8;
        d[o] = list[s]; d[o + 1] = list[s + 1]; d[o + 2] = list[s + 2]; d[o + 3] = list[s + 3];
        d[o + 4] = list[s + 4]; d[o + 5] = list[s + 5]; d[o + 6] = stampNorm(list[s + 2]); d[o + 7] = 0;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, stampBuf);
      gl.bufferData(gl.ARRAY_BUFFER, d, gl.STREAM_DRAW);
      gl.bindFramebuffer(gl.FRAMEBUFFER, FB.dep);
      gl.viewport(0, 0, W, H);
      if (!depPending) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
      gl.useProgram(Pg.stamp.p);
      gl.uniform2f(Pg.stamp.U.uSize, W, H);
      bindTex(Pg.stamp, 'uFib2', T.fib2, 0);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindVertexArray(stampVao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
      depPending = true;
    },
    step(n = 1, dt = SIM_DT) {
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
      for (let k = 0; k < n; k++) {
        if (steps % 6 === 0) {
          gl.useProgram(Pg.near.p);
          gl.uniform2i(Pg.near.U.uSize, W, H);
          gl.uniform1f(Pg.near.U.uAddDep, depPending ? 1 : 0);
          bindTex(Pg.near, 'uState', T.state[0], 0); bindTex(Pg.near, 'uDep', T.dep, 1);
          pass(FB.near[0], NW, NH);
          for (let b = 0; b < K.nearBlur; b++) {
            gl.useProgram(Pg.blur.p);
            gl.uniform2i(Pg.blur.U.uSize, NW, NH);
            bindTex(Pg.blur, 'uSrc', T.near[b % 2], 0);
            pass(FB.near[1 - b % 2], NW, NH);
          }
        }
        const nearTex = T.near[K.nearBlur % 2];
        const e = Pg.ex;
        gl.useProgram(e.p);
        gl.uniform2i(e.U.uSize, W, H);
        gl.uniform1f(e.U.uDt, dt);
        gl.uniform1f(e.U.uAbsorb, P.absorb); gl.uniform1f(e.U.uFilter, P.filter);
        gl.uniform1f(e.U.uEvapW, P.evapW); gl.uniform1f(e.U.uEvapS, P.evapS); gl.uniform1f(e.U.uDrain, P.drain);
        gl.uniform1f(e.U.uAddDep, depPending ? 1 : 0);
        bindTex(e, 'uState', T.state[0], 0); bindTex(e, 'uFixed', T.fixed[pfi], 1);
        bindTex(e, 'uFib', T.fib, 2); bindTex(e, 'uNear', nearTex, 3); bindTex(e, 'uDep', T.dep, 4);
        pass(FB.ex[pfi], W, H);
        pfi = 1 - pfi; depPending = false;
        const fl = Pg.flow;
        gl.useProgram(fl.p);
        gl.uniform2i(fl.U.uSize, W, H);
        gl.uniform1f(fl.U.uDt, dt);
        bindTex(fl, 'uState', T.state[1], 0); bindTex(fl, 'uFib', T.fib, 1);
        pass(FB.flow, W, H);
        steps++;
      }
    },
    // refresh the view texture the renderer samples
    view() {
      const v = Pg.view;
      gl.useProgram(v.p);
      bindTex(v, 'uState', T.state[0], 0); bindTex(v, 'uFixed', T.fixed[pfi], 1);
      bindTex(v, 'uFib', T.fib, 2); bindTex(v, 'uFib2', T.fib2, 3);
      pass(FB.view, W, H);
      gl.bindTexture(gl.TEXTURE_2D, T.view);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    },
    // read everything back (for the parity check, and for saving a painting)
    read() {
      const st = new Float32Array(N * 4), fx = new Float32Array(N * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, FB.clear[0]);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.FLOAT, st);
      gl.bindFramebuffer(gl.FRAMEBUFFER, FB.clear[2 + pfi]);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.FLOAT, fx);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { st, fx };
    },
    // the 8-bit view, for saving a finished painting
    readView() {
      const px = new Uint8Array(N * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, FB.view);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return px;
    },
    // a fresh sheet; with `fixed` (from read()), a dry painting restored
    clear(fixed = null) {
      for (const fb of FB.clear) { gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
      if (fixed) { gl.bindTexture(gl.TEXTURE_2D, T.fixed[pfi]); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RGBA, gl.FLOAT, fixed); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      steps = 0; depPending = false;
    },
    free() {
      for (const t of [T.fib, T.fib2, ...T.state, ...T.fixed, T.dep, ...T.near, T.view]) gl.deleteTexture(t);
      for (const fb of [...FB.ex, FB.flow, ...FB.near, FB.dep, FB.view, ...FB.clear]) gl.deleteFramebuffer(fb);
      gl.deleteBuffer(stampBuf); gl.deleteVertexArray(stampVao);
    },
  };
  G.clear();
  return G;
}

// lay the same strokes on the CPU model and the GPU model and compare: run in a page with
//   (await import('./scenes/ink/gpu.js')).parity(gl)
export async function parity(gl, { W = 128, H = 128, kind = 'raw', steps = 480 } = {}) {
  const { createPaper } = await import('./paper.js');
  const { createBrush } = await import('./brush.js');
  const cpu = createPaper(W, H, { kind, seed: 21 });
  const gpu = createGpuPaper(gl, W, H, { fibres: cpu.F });
  const b1 = createBrush('mixed', 5), b2 = createBrush('mixed', 5);
  b1.dip({ water: 1e9, carbon: 0.5e9 }); b2.dip({ water: 1e9, carbon: 0.5e9 });
  // the CPU brush must lay stamps the same way: collect them instead of stamping directly
  for (let k = 0; k <= 40; k++) {
    const x = 20 + k * 2.2, y = 64 + Math.sin(k / 6) * 20;
    const list = b2.move(x, y, 0.6, 1 / 60);
    b1.move(x, y, 0.6, 1 / 60);   // keeps b1 in step (its stamps are discarded)
    for (let s = 0; s < list.length; s += 6) cpu.stamp(list[s], list[s + 1], list[s + 2], list[s + 3], list[s + 4], list[s + 5]);
    gpu.stamps(list);
    for (let i = 0; i < 4; i++) cpu.step();
    gpu.step(4);
  }
  for (let k = 0; k < steps; k++) cpu.step();
  gpu.step(steps);
  const { st, fx } = gpu.read();
  let dw = 0, dc = 0, sw = 0, sc = 0;
  for (let o = 0; o < W * H; o++) {
    const gw = st[o * 4] + st[o * 4 + 1], cw = cpu.s[o] + cpu.w[o];
    const gc = st[o * 4 + 2] + st[o * 4 + 3] + fx[o * 4], cc = cpu.ink(o);
    dw += Math.abs(gw - cw); dc += Math.abs(gc - cc); sw += cw; sc += cc;
  }
  gpu.free();
  return { water: dw / sw, carbon: dc / sc, cpuWater: sw, cpuCarbon: sc };
}
