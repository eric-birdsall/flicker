// Espresso renderer: lit meshes on a kitchen counter, a shadow map from the window, polished and
// brushed steel reflecting the room, a stream of coffee and the puck's underside drawn from the
// shot model. Linear HDR, tone-mapped at the end.
import { compile, texture, target, fullscreen } from '../../core/gl.js';
import { M4 } from '../../core/mesh.js';
import { NC } from './shot.js';

const COMMON = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform mat4 uVP, uLVP;
uniform vec3 uEye, uSun, uSunCol, uSky, uRoom;
uniform float uTime;
uniform sampler2D uShadow;
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), f.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ s += a * vnoise(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
// the room, as seen in reflections: a bright window to the left and behind, plaster, the counter
vec3 env(vec3 d){
  vec3 c = mix(uRoom * 2.0, uRoom * 4.5, smoothstep(-0.3, 0.4, d.y));
  c *= 0.8 + 0.4 * smoothstep(-0.2, 0.6, -d.x);   // the window side of the room is brighter
  vec2 w = vec2(atan(d.x, -d.z), d.y);
  float win = smoothstep(0.08, 0.0, abs(w.x + 0.75) - 0.42) * smoothstep(0.06, 0.0, abs(w.y - 0.32) - 0.26);
  float bars = step(0.012, abs(fract((w.x + 0.75) * 3.0) - 0.5)) * step(0.01, abs(w.y - 0.32));
  c += uSky * 5.0 * win * bars;
  c += uSunCol * 0.15 * pow(max(dot(d, uSun), 0.0), 30.0);
  return c;
}
float shadowAt(vec3 p, vec3 n){
  vec4 q = uLVP * vec4(p + n * 0.006, 1.0);
  vec3 s = q.xyz / q.w * 0.5 + 0.5;
  if (s.x < 0.0 || s.y < 0.0 || s.x > 1.0 || s.y > 1.0 || s.z > 1.0) return 1.0;
  float sum = 0.0;
  vec2 texel = vec2(1.0 / 2048.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    float d = texture(uShadow, s.xy + vec2(x, y) * texel * 1.5).r;
    sum += s.z - 0.0025 <= d ? 1.0 : 0.0;
  }
  return sum / 9.0;
}
`;

const VS_OBJ = COMMON + `
in vec3 aP; in vec3 aN; in vec3 aC; in vec3 aM;
out vec3 vP; out vec3 vN; out vec3 vC; out vec3 vM;
void main(){ vP = aP; vN = aN; vC = aC; vM = aM; gl_Position = uVP * vec4(aP, 1.0); }`;

const FS_OBJ = COMMON + `
in vec3 vP; in vec3 vN; in vec3 vC; in vec3 vM;
uniform sampler2D uPuck;    // the bed in the basket / the puck's underside: rgb colour, a wetness
out vec4 oC;
void main(){
  vec3 n = normalize(vN);
  vec3 V = normalize(uEye - vP);
  if (dot(n, V) < 0.0) n = -n;
  int m = int(vM.x + 0.5);
  vec2 uv = vM.yz;
  vec3 alb = vC;
  float metal = 0.0, rough = 0.8, spec = 0.04, emit = 0.0;
  if (m == 1) {            // honed limestone counter, faint veins
    float v = fbm(vP.xz * vec2(6.0, 14.0) + fbm(vP.xz * 3.0) * 2.0);
    alb = vec3(0.72, 0.69, 0.64) * (0.92 + 0.12 * v) * (1.0 - 0.12 * smoothstep(0.62, 0.66, v));
    rough = 0.45;
  } else if (m == 2) {     // lime plaster
    alb = vec3(0.78, 0.75, 0.7) * (0.93 + 0.1 * fbm(vP.xy * 12.0));
  } else if (m == 3) {     // brushed steel
    metal = 1.0; rough = 0.32;
    alb = vec3(0.62, 0.62, 0.63) * (0.93 + 0.07 * vnoise(vec2(dot(vP, vec3(1.0, 0.0, 0.0)) * 3.0, vP.y * 900.0)));
  } else if (m == 4) {     // polished chrome
    metal = 1.0; rough = 0.06; alb = vec3(0.8, 0.8, 0.82);
  } else if (m == 5) {     // oiled walnut
    float g = fbm(vec2(uv.x * 2.5, uv.y * 70.0));
    alb = vec3(0.24, 0.14, 0.08) * (0.7 + 0.5 * g); rough = 0.35; spec = 0.05;
  } else if (m == 6) {     // black rubber and plastic
    alb = vec3(0.025); rough = 0.6;
  } else if (m == 7) {     // glazed ceramic
    rough = 0.12; spec = 0.05;
  } else if (m == 9) {     // ground coffee (vC is its colour)
    float gr = hash12(floor(vP.xz * 2600.0) + floor(vP.y * 2600.0));
    alb = vC * (0.75 + 0.5 * gr); rough = 0.95;
  } else if (m == 10) {    // roasted beans: a little oily sheen
    alb = vC * (0.85 + 0.25 * vnoise(vP.xz * 900.0)); rough = 0.4; spec = 0.045;
  } else if (m == 11) {    // the window glass, seen directly: bright sky beyond
    emit = 1.0;
  } else if (m == 12) {    // gauge face: ivory with ticks from 0 to 15 bar
    vec2 q = uv - 0.5; float a = atan(q.x, q.y), r = length(q);
    float arc = smoothstep(2.4, 2.35, abs(a));
    float t = fract((a + 2.4) / 4.8 * 15.0 + 0.5);
    float tick = arc * step(0.36, r) * step(r, 0.45) * smoothstep(0.08, 0.0, abs(t - 0.5));
    float nine = smoothstep(0.03, 0.0, abs(a - (9.0 / 15.0 * 4.8 - 2.4))) * step(0.3, r) * step(r, 0.46);
    alb = vec3(0.9, 0.87, 0.8) * (1.0 - 0.85 * tick);
    alb = mix(alb, vec3(0.6, 0.1, 0.05), nine * 0.8);
    rough = 0.2; spec = 0.05;
  } else if (m == 13) {    // matte black powder-coated metal
    alb = vec3(0.035, 0.035, 0.038); rough = 0.5; spec = 0.04;
  } else if (m == 14) {    // the bed / puck, drawn from the model's texture
    vec4 t = texture(uPuck, uv);
    float gr = hash12(floor(uv * 260.0));
    alb = t.rgb * (0.8 + 0.4 * gr); rough = mix(0.95, 0.35, t.a); spec = mix(0.02, 0.05, t.a);
  } else if (m == 15) {    // the coffee in the cup: crema on top
    float swirl = fbm(uv * 9.0 + vec2(sin(uTime * 0.2), cos(uTime * 0.17)) * 0.3);
    alb = mix(vC, vC * vec3(1.25, 1.1, 0.85), smoothstep(0.4, 0.7, swirl));
    alb *= 0.9 + 0.2 * smoothstep(0.45, 0.5, length(uv - 0.5));
    rough = 0.25; spec = 0.04;
  } else if (m == 16) {    // linen towel
    alb = vC * (0.85 + 0.15 * step(0.5, fract(uv.x * 60.0)) * step(0.5, fract(uv.y * 60.0)));
  }
  float sh = shadowAt(vP, n);
  float diff = max(dot(n, uSun), 0.0);
  vec3 R = reflect(-V, n);
  float fres = spec + (1.0 - spec) * pow(1.0 - max(dot(n, V), 0.0), 5.0);
  vec3 Hv = normalize(uSun + V);
  float sp = pow(max(dot(n, Hv), 0.0), mix(8.0, 400.0, 1.0 - rough)) * mix(1.0, 12.0, 1.0 - rough);
  vec3 amb = mix(uRoom * 0.55, uRoom * 1.0, n.y * 0.5 + 0.5);
  vec3 col;
  if (metal > 0.5) {
    // blurry reflections for brushed steel: average a few directions
    vec3 e = env(R);
    if (rough > 0.2) e = (e + env(normalize(R + vec3(0.12, 0.05, 0.0))) + env(normalize(R - vec3(0.12, -0.03, 0.06)))) / 3.0;
    col = alb * (e * 0.9 + uSunCol * sp * sh * 0.2) + alb * amb * 0.05;
  } else {
    col = alb * (uSunCol * diff * sh + amb) + (env(R) * fres * (1.0 - rough) + uSunCol * sp * sh * spec) ;
  }
  if (emit > 0.0) col = uSky * 4.5 * (0.9 + 0.1 * vnoise(vP.xy * 3.0));
  oC = vec4(col, 1.0);
}`;

const VS_SHADOW = `#version 300 es
in vec3 aP; uniform mat4 uLVP; void main(){ gl_Position = uLVP * vec4(aP, 1.0); }`;
const FS_SHADOW = `#version 300 es
precision mediump float; out vec4 o; void main(){ o = vec4(1.0); }`;

// the stream and drops of coffee: camera-facing ribbons and blobs, see-through at their thin edges
const VS_LIQ = COMMON + `
in vec3 aP; in vec4 aD;   // aD: across (-1..1), along (0..1), strength, crema
out vec4 vD; out vec3 vP;
void main(){ vD = aD; vP = aP; gl_Position = uVP * vec4(aP, 1.0); }`;
const FS_LIQ = COMMON + `
in vec4 vD; in vec3 vP;
out vec4 oC;
void main(){
  float x = vD.x;
  float edge = 1.0 - x * x;
  if (edge <= 0.0) discard;
  // strong coffee is near black-red; as it thins it goes amber, then pale blond
  vec3 dark = vec3(0.09, 0.03, 0.012), amber = vec3(0.5, 0.25, 0.08), blond = vec3(0.85, 0.62, 0.32);
  float s = vD.z;
  vec3 c = s > 0.5 ? mix(amber, dark, (s - 0.5) * 2.0) : mix(blond, amber, s * 2.0);
  // tiger stripes: bands of crema foam running down the stream
  float stripe = smoothstep(0.3, 0.9, sin(vD.y * 90.0 - uTime * 30.0 + x * 2.0 + vnoise(vec2(vD.y * 20.0 - uTime * 6.0, x * 3.0)) * 4.0));
  c = mix(c, vec3(0.62, 0.38, 0.17), stripe * vD.w * 0.6);
  vec3 n = normalize(vec3(x, 0.0, sqrt(edge)));
  float light = 0.55 + 0.45 * max(n.x * 0.5 + 0.5, 0.0);
  vec3 col = c * (uSunCol * 0.35 + uRoom) * light + uSky * 2.0 * pow(sqrt(edge), 8.0) * 0.15;
  col += uSky * 1.5 * smoothstep(0.75, 1.0, 1.0 - abs(x - 0.45)) * 0.35;   // a glint down one side
  oC = vec4(col, clamp(edge * 3.0, 0.0, 1.0) * 0.96);
}`;

const VS_FS = `#version 300 es
in vec2 a; out vec2 v; void main(){ v = a * 0.5 + 0.5; gl_Position = vec4(a, 0.0, 1.0); }`;
const FS_POST = `#version 300 es
precision highp float;
in vec2 v; out vec4 oC;
uniform sampler2D uScene;
uniform float uExposure, uTime;
float h(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main(){
  vec3 c = texture(uScene, v).rgb;
  vec3 b = textureLod(uScene, v, 4.0).rgb * 0.5 + textureLod(uScene, v, 6.0).rgb * 0.5;
  c += max(b - 1.2, 0.0) * 0.25;
  c *= uExposure;
  c *= 1.0 - 0.25 * pow(length((v - 0.5) * vec2(1.0, 0.8)) * 1.3, 2.4);
  c = pow(aces(c), vec3(1.0 / 2.2));
  c += (h(vec3(gl_FragCoord.xy, fract(uTime) * 61.0)) - 0.5) / 128.0;
  oC = vec4(c, 1.0);
}`;

export function createRenderer(gl) {
  const P = {
    obj: compile(gl, VS_OBJ, FS_OBJ, ['aP', 'aN', 'aC', 'aM']),
    shadow: compile(gl, VS_SHADOW, FS_SHADOW, ['aP']),
    liq: compile(gl, VS_LIQ, FS_LIQ, ['aP', 'aD']),
    post: compile(gl, VS_FS, FS_POST, ['a']),
  };
  // shadow map
  const SM = 2048;
  const shTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, shTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, SM, SM, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const shFbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, shFbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shTex, 0);
  const shColor = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, shColor);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, SM, SM);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, shColor);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  // the puck texture: NC × NC columns, upsampled
  const PT = 64;
  const puckTex = texture(gl, PT, PT, { internal: gl.RGBA8, filter: gl.LINEAR });
  const puckBuf = new Uint8Array(PT * PT * 4);

  function meshVao(layout) {
    const vao = gl.createVertexArray(), buf = gl.createBuffer();
    const stride = layout.reduce((a, b) => a + b, 0);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    let off = 0;
    layout.forEach((n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride * 4, off * 4); off += n; });
    gl.bindVertexArray(null);
    return { vao, buf, n: 0, stride };
  }
  const meshes = { static: meshVao([3, 3, 3, 3]), dyn: meshVao([3, 3, 3, 3]), liq: meshVao([3, 4]) };
  const upload = (m, data, usage) => { gl.bindBuffer(gl.ARRAY_BUFFER, m.buf); gl.bufferData(gl.ARRAY_BUFFER, data, usage); m.n = data.length / m.stride; };

  let scene = null, sw = 0, sh = 0;
  const R = {
    setStatic(d) { upload(meshes.static, d, gl.STATIC_DRAW); },
    setDynamic(d) { upload(meshes.dyn, d, gl.DYNAMIC_DRAW); },
    setLiquid(d) { upload(meshes.liq, d, gl.DYNAMIC_DRAW); },
    // colour and wetness per column, for the bed on top or the puck seen from below
    setPuck(fn) {
      for (let j = 0; j < PT; j++) for (let i = 0; i < PT; i++) {
        const c = fn(i / PT * NC, j / PT * NC), o = (i + j * PT) * 4;
        puckBuf[o] = c[0] * 255; puckBuf[o + 1] = c[1] * 255; puckBuf[o + 2] = c[2] * 255; puckBuf[o + 3] = c[3] * 255;
      }
      gl.bindTexture(gl.TEXTURE_2D, puckTex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, PT, PT, gl.RGBA, gl.UNSIGNED_BYTE, puckBuf);
    },
    resize(w, h, scale) {
      const a = Math.max(1, Math.round(w * scale)), b = Math.max(1, Math.round(h * scale));
      if (scene && a === sw && b === sh) return;
      if (scene) scene.free();
      scene = target(gl, a, b, { float: true, depth: true, mips: true });
      sw = a; sh = b;
    },
    draw(V, dest, outW, outH) {
      // light's view: an orthographic box around the counter, looking along the sun
      const s = V.sun, eye = [s[0] * 3, s[1] * 3, s[2] * 3];
      const lv = M4.lookAt(eye, [0, 0, 0], [0, 1, 0]);
      const o = 1.3, n = 0.5, f = 6;
      const lp = new Float32Array([1 / o, 0, 0, 0, 0, 1 / o, 0, 0, 0, 0, -2 / (f - n), 0, 0, 0, -(f + n) / (f - n), 1]);
      const lvp = M4.mul(lp, lv);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
      gl.bindFramebuffer(gl.FRAMEBUFFER, shFbo);
      gl.viewport(0, 0, SM, SM);
      gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT);
      gl.useProgram(P.shadow.p);
      gl.uniformMatrix4fv(P.shadow.U.uLVP, false, lvp);
      for (const m of [meshes.static, meshes.dyn]) if (m.n) { gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.n); }

      gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fbo);
      gl.viewport(0, 0, sw, sh);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const set = (p) => {
        const U = p.U;
        gl.useProgram(p.p);
        if (U.uVP) gl.uniformMatrix4fv(U.uVP, false, V.vp);
        if (U.uLVP) gl.uniformMatrix4fv(U.uLVP, false, lvp);
        if (U.uEye) gl.uniform3fv(U.uEye, V.eye);
        if (U.uSun) gl.uniform3fv(U.uSun, V.sun);
        if (U.uSunCol) gl.uniform3fv(U.uSunCol, V.sunCol);
        if (U.uSky) gl.uniform3fv(U.uSky, V.sky);
        if (U.uRoom) gl.uniform3fv(U.uRoom, V.room);
        if (U.uTime) gl.uniform1f(U.uTime, V.time);
        if (U.uShadow) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, shTex); gl.uniform1i(U.uShadow, 1); }
        if (U.uPuck) { gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, puckTex); gl.uniform1i(U.uPuck, 2); }
      };
      set(P.obj);
      for (const m of [meshes.static, meshes.dyn]) if (m.n) { gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.n); }
      if (meshes.liq.n) {
        set(P.liq);
        gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        gl.bindVertexArray(meshes.liq.vao); gl.drawArrays(gl.TRIANGLES, 0, meshes.liq.n);
        gl.depthMask(true); gl.disable(gl.BLEND);
      }
      gl.bindVertexArray(null);
      gl.disable(gl.DEPTH_TEST);
      gl.bindTexture(gl.TEXTURE_2D, scene.tex);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.bindFramebuffer(gl.FRAMEBUFFER, dest);
      gl.viewport(0, 0, outW, outH);
      gl.useProgram(P.post.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, scene.tex); gl.uniform1i(P.post.U.uScene, 0);
      gl.uniform1f(P.post.U.uExposure, V.exposure);
      gl.uniform1f(P.post.U.uTime, V.time);
      fullscreen(gl);
    },
  };
  return R;
}
