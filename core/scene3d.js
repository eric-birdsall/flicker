// A small lit-mesh renderer shared by the indoor scenes: meshes with per-vertex material ids, a
// shadow map from one directional light, reflections of the room, linear HDR and a tone-mapped
// finish. A scene supplies its materials, how its room looks in reflections, and any extra passes.
//
// Vertex layout (12 floats, as core/mesh.js Builder writes): position, normal, colour, [material, u, v].
import { compile, target, fullscreen } from './gl.js';
import { M4 } from './mesh.js';

export const GLSL_COMMON = `#version 300 es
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
struct Surf { vec3 alb; float metal; float rough; float spec; vec3 emit; };
`;

const VS_OBJ = `
in vec3 aP; in vec3 aN; in vec3 aC; in vec3 aM;
out vec3 vP; out vec3 vN; out vec3 vC; out vec3 vM;
void main(){ vP = aP; vN = aN; vC = aC; vM = aM; gl_Position = uVP * vec4(aP, 1.0); }`;

const FS_OBJ = `
in vec3 vP; in vec3 vN; in vec3 vC; in vec3 vM;
out vec4 oC;
void main(){
  vec3 n = normalize(vN);
  vec3 V = normalize(uEye - vP);
  if (dot(n, V) < 0.0) n = -n;
  int m = int(vM.x + 0.5);
  vec2 uv = vM.yz;
  Surf s = Surf(vC, 0.0, 0.8, 0.04, vec3(0.0));
  material(m, uv, vP, n, s);
  float sh = shadowAt(vP, n);
  float diff = max(dot(n, uSun), 0.0);
  vec3 R = reflect(-V, n);
  float fres = s.spec + (1.0 - s.spec) * pow(1.0 - max(dot(n, V), 0.0), 5.0);
  vec3 Hv = normalize(uSun + V);
  float sp = pow(max(dot(n, Hv), 0.0), mix(8.0, 400.0, 1.0 - s.rough)) * mix(1.0, 12.0, 1.0 - s.rough);
  vec3 amb = mix(uRoom * 0.55, uRoom * 1.0, n.y * 0.5 + 0.5);
  vec3 col;
  if (s.metal > 0.5) {
    // blurry reflections for brushed metal: average a few directions
    vec3 e = env(R);
    if (s.rough > 0.2) e = (e + env(normalize(R + vec3(0.12, 0.05, 0.0))) + env(normalize(R - vec3(0.12, -0.03, 0.06)))) / 3.0;
    col = s.alb * (e * 0.9 + uSunCol * sp * sh * 0.2) + s.alb * amb * 0.05;
  } else {
    col = s.alb * (uSunCol * diff * sh + amb) + (env(R) * fres * (1.0 - s.rough) + uSunCol * sp * sh * s.spec);
  }
  if (s.emit != vec3(0.0)) col = s.emit;
  oC = vec4(col, 1.0);
}`;

// materials listed in noShadow (up to 4, e.g. a translucent screen the light comes through) cast none
const VS_SHADOW = `#version 300 es
in vec3 aP; in vec3 aN; in vec3 aC; in vec3 aM; uniform mat4 uLVP; uniform vec4 uNoShadow;
void main(){
  int m = int(aM.x + 0.5);
  bool skip = m == int(uNoShadow.x) || m == int(uNoShadow.y) || m == int(uNoShadow.z) || m == int(uNoShadow.w);
  gl_Position = skip ? vec4(2.0, 2.0, 2.0, 1.0) : uLVP * vec4(aP, 1.0);
}`;
const FS_SHADOW = `#version 300 es
precision mediump float; out vec4 o; void main(){ o = vec4(1.0); }`;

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

// opts:
//   env        GLSL defining vec3 env(vec3 d): the room as seen in reflections
//   materials  GLSL defining void material(int m, vec2 uv, vec3 P, vec3 n, inout Surf s)
//   uniforms   extra GLSL declarations for the object shader (samplers and the like)
//   textures   { uniformName: () => WebGLTexture }, bound wherever a program uses them
//   shadowBox  half-size of the light's orthographic box, in metres
export function createScene3D(gl, { env, materials, uniforms = '', textures = {}, shadowBox = 1.3, noShadow = [] } = {}) {
  const ns = [0, 1, 2, 3].map(i => noShadow[i] ?? -1);
  const head = GLSL_COMMON + uniforms + '\n' + env + '\n';
  const P = {
    obj: compile(gl, head + VS_OBJ, head + materials + FS_OBJ, ['aP', 'aN', 'aC', 'aM']),
    shadow: compile(gl, VS_SHADOW, FS_SHADOW, ['aP', 'aN', 'aC', 'aM']),
    post: compile(gl, VS_FS, FS_POST, ['a']),
  };
  const SM = 2048;
  const shTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, shTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, SM, SM, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const shFbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, shFbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shTex, 0);
  const shColor = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, shColor);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, SM, SM);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, shColor);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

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
  const upload = (m, data, usage = gl.DYNAMIC_DRAW) => { gl.bindBuffer(gl.ARRAY_BUFFER, m.buf); gl.bufferData(gl.ARRAY_BUFFER, data, usage); m.n = data.length / m.stride; };
  const meshes = { static: meshVao([3, 3, 3, 3]), dyn: meshVao([3, 3, 3, 3]) };
  const texNames = Object.keys(textures);

  let scene = null, sw = 0, sh = 0, lvp = null, V = null;
  // bind a program with the shared uniforms and any scene textures it uses
  function use(prog) {
    const U = prog.U;
    gl.useProgram(prog.p);
    if (U.uVP) gl.uniformMatrix4fv(U.uVP, false, V.vp);
    if (U.uLVP) gl.uniformMatrix4fv(U.uLVP, false, lvp);
    if (U.uEye) gl.uniform3fv(U.uEye, V.eye);
    if (U.uSun) gl.uniform3fv(U.uSun, V.sun);
    if (U.uSunCol) gl.uniform3fv(U.uSunCol, V.sunCol);
    if (U.uSky) gl.uniform3fv(U.uSky, V.sky);
    if (U.uRoom) gl.uniform3fv(U.uRoom, V.room);
    if (U.uTime) gl.uniform1f(U.uTime, V.time);
    if (U.uShadow) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, shTex); gl.uniform1i(U.uShadow, 1); }
    texNames.forEach((name, i) => {
      if (!U[name]) return;
      gl.activeTexture(gl.TEXTURE2 + i); gl.bindTexture(gl.TEXTURE_2D, textures[name]()); gl.uniform1i(U[name], 2 + i);
    });
    return U;
  }
  const S = {
    head,                                   // GLSL_COMMON + uniforms + env, for a scene's own programs
    compile: (vs, fs, attribs) => compile(gl, head + vs, head + fs, attribs),
    meshVao, upload, use,
    setStatic(d) { upload(meshes.static, d, gl.STATIC_DRAW); },
    setDynamic(d) { upload(meshes.dyn, d, gl.DYNAMIC_DRAW); },
    resize(w, h, scale) {
      const a = Math.max(1, Math.round(w * scale)), b = Math.max(1, Math.round(h * scale));
      if (scene && a === sw && b === sh) return;
      if (scene) scene.free();
      scene = target(gl, a, b, { float: true, depth: true, mips: true });
      sw = a; sh = b;
    },
    // view: { vp, eye, sun, sunCol, sky, room, time, exposure }; after(use) draws extra passes
    draw(view, dest, outW, outH, after) {
      V = view;
      const s = V.sun, eye = [s[0] * 3, s[1] * 3, s[2] * 3];
      const lv = M4.lookAt(eye, [0, 0, 0], [0, 1, 0]);
      const o = shadowBox, n = 0.5, f = 6;
      const lp = new Float32Array([1 / o, 0, 0, 0, 0, 1 / o, 0, 0, 0, 0, -2 / (f - n), 0, 0, 0, -(f + n) / (f - n), 1]);
      lvp = M4.mul(lp, lv);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
      gl.bindFramebuffer(gl.FRAMEBUFFER, shFbo);
      gl.viewport(0, 0, SM, SM);
      gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT);
      gl.useProgram(P.shadow.p);
      gl.uniformMatrix4fv(P.shadow.U.uLVP, false, lvp);
      gl.uniform4f(P.shadow.U.uNoShadow, ns[0], ns[1], ns[2], ns[3]);
      for (const m of [meshes.static, meshes.dyn]) if (m.n) { gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.n); }

      gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fbo);
      gl.viewport(0, 0, sw, sh);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      use(P.obj);
      for (const m of [meshes.static, meshes.dyn]) if (m.n) { gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.n); }
      if (after) after(use);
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
  return S;
}
