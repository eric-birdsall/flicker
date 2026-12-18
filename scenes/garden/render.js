// Zen garden renderer: the gravel bed as a displaced grid with per-pixel normals and grain, stones and
// everything around them as lit meshes, maple leaves as cut-out quads. Shadows are found by marching
// toward the sun over the gravel's height field, so every groove, stone and tool shadows exactly.
// Rendered in linear HDR, then tone-mapped with a touch of bloom and grain.
import { compile, texture, target, fullscreen } from '../../core/gl.js';
import { W, D, NX, NZ, DX, MAT } from './sand.js';

// ---------------- small matrix helpers ----------------
export const M4 = {
  perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
  },
  lookAt(e, t, up = [0, 1, 0]) {
    let zx = e[0] - t[0], zy = e[1] - t[1], zz = e[2] - t[2];
    let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
    let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
    l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return new Float32Array([xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
      -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1]);
  },
  mul(a, b) {
    const o = new Float32Array(16);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k];
      o[i * 4 + j] = s;
    }
    return o;
  },
  invert(m) {
    const inv = new Float32Array(16);
    const a = m;
    inv[0] = a[5] * a[10] * a[15] - a[5] * a[11] * a[14] - a[9] * a[6] * a[15] + a[9] * a[7] * a[14] + a[13] * a[6] * a[11] - a[13] * a[7] * a[10];
    inv[4] = -a[4] * a[10] * a[15] + a[4] * a[11] * a[14] + a[8] * a[6] * a[15] - a[8] * a[7] * a[14] - a[12] * a[6] * a[11] + a[12] * a[7] * a[10];
    inv[8] = a[4] * a[9] * a[15] - a[4] * a[11] * a[13] - a[8] * a[5] * a[15] + a[8] * a[7] * a[13] + a[12] * a[5] * a[11] - a[12] * a[7] * a[9];
    inv[12] = -a[4] * a[9] * a[14] + a[4] * a[10] * a[13] + a[8] * a[5] * a[14] - a[8] * a[6] * a[13] - a[12] * a[5] * a[10] + a[12] * a[6] * a[9];
    inv[1] = -a[1] * a[10] * a[15] + a[1] * a[11] * a[14] + a[9] * a[2] * a[15] - a[9] * a[3] * a[14] - a[13] * a[2] * a[11] + a[13] * a[3] * a[10];
    inv[5] = a[0] * a[10] * a[15] - a[0] * a[11] * a[14] - a[8] * a[2] * a[15] + a[8] * a[3] * a[14] + a[12] * a[2] * a[11] - a[12] * a[3] * a[10];
    inv[9] = -a[0] * a[9] * a[15] + a[0] * a[11] * a[13] + a[8] * a[1] * a[15] - a[8] * a[3] * a[13] - a[12] * a[1] * a[11] + a[12] * a[3] * a[9];
    inv[13] = a[0] * a[9] * a[14] - a[0] * a[10] * a[13] - a[8] * a[1] * a[14] + a[8] * a[2] * a[13] + a[12] * a[1] * a[10] - a[12] * a[2] * a[9];
    inv[2] = a[1] * a[6] * a[15] - a[1] * a[7] * a[14] - a[5] * a[2] * a[15] + a[5] * a[3] * a[14] + a[13] * a[2] * a[7] - a[13] * a[3] * a[6];
    inv[6] = -a[0] * a[6] * a[15] + a[0] * a[7] * a[14] + a[4] * a[2] * a[15] - a[4] * a[3] * a[14] - a[12] * a[2] * a[7] + a[12] * a[3] * a[6];
    inv[10] = a[0] * a[5] * a[15] - a[0] * a[7] * a[13] - a[4] * a[1] * a[15] + a[4] * a[3] * a[13] + a[12] * a[1] * a[7] - a[12] * a[3] * a[5];
    inv[14] = -a[0] * a[5] * a[14] + a[0] * a[6] * a[13] + a[4] * a[1] * a[14] - a[4] * a[2] * a[13] - a[12] * a[1] * a[6] + a[12] * a[2] * a[5];
    inv[3] = -a[1] * a[6] * a[11] + a[1] * a[7] * a[10] + a[5] * a[2] * a[11] - a[5] * a[3] * a[10] - a[9] * a[2] * a[7] + a[9] * a[3] * a[6];
    inv[7] = a[0] * a[6] * a[11] - a[0] * a[7] * a[10] - a[4] * a[2] * a[11] + a[4] * a[3] * a[10] + a[8] * a[2] * a[7] - a[8] * a[3] * a[6];
    inv[11] = -a[0] * a[5] * a[11] + a[0] * a[7] * a[9] + a[4] * a[1] * a[11] - a[4] * a[3] * a[9] - a[8] * a[1] * a[7] + a[8] * a[3] * a[5];
    inv[15] = a[0] * a[5] * a[10] - a[0] * a[6] * a[9] - a[4] * a[1] * a[10] + a[4] * a[2] * a[9] + a[8] * a[1] * a[6] - a[8] * a[2] * a[5];
    let det = a[0] * inv[0] + a[1] * inv[4] + a[2] * inv[8] + a[3] * inv[12];
    det = 1 / det;
    for (let i = 0; i < 16; i++) inv[i] *= det;
    return inv;
  },
};

// ---------------- shaders ----------------
const COMMON = `#version 300 es
precision highp float;
precision highp sampler2D;
precision highp int;
uniform mat4 uVP;
uniform vec3 uEye, uSun, uSunCol, uSky, uGnd;
uniform float uTime, uSteps;
uniform sampler2D uH;          // r: surface (gravel or moss), g: highest thing over the cell, b: material
uniform vec4 uCapA[6], uCapB[6];
uniform int uNCap;
uniform vec4 uLeaf[16];
uniform int uNLeaf;
uniform vec4 uClus[14];
uniform int uNClus;
uniform vec4 uCursor;          // xz, radius, strength
const vec2 BED = vec2(${W.toFixed(4)}, ${D.toFixed(4)});
const vec2 RES = vec2(${NX}.0, ${NZ}.0);
const float CELL = ${DX.toFixed(6)};

float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), f.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ s += a * vnoise(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
vec2 bedUV(vec2 xz){ return (xz + BED * 0.5) / BED; }
// the tallest thing standing over a point: gravel, moss or stone in the bed, the timber frame around it
float occAt(vec2 xz){
  vec2 uv = bedUV(xz);
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) {
    vec2 d = abs(xz) - BED * 0.5;
    return max(d.x, d.y) < 0.07 ? 0.03 : -1.0;
  }
  return textureLod(uH, uv, 0.0).g;
}
// distance from a ray (o + d t, t > 0) to a segment a–b
float raySeg(vec3 o, vec3 d, vec3 a, vec3 b){
  vec3 ba = b - a, oa = o - a;
  float dd = dot(d, ba), bb = dot(ba, ba);
  float den = bb - dd * dd;
  float s = den > 1e-8 ? clamp((dot(oa, ba) - dot(oa, d) * dd) / den, 0.0, 1.0) : 0.0;
  vec3 q = a + ba * s;
  float t = max(dot(q - o, d), 0.0);
  return length(o + d * t - q);
}
// sunlight reaching p: march toward the sun over the height field, then the tools, loose leaves and the maple
float sunShadow(vec3 p){
  float res = 1.0, t = 0.002;
  for (int i = 0; i < 40; i++) {
    if (float(i) >= uSteps) break;
    vec3 q = p + uSun * t;
    if (q.y > 0.42) break;
    float d = q.y - occAt(q.xz);
    if (d < 0.0) { res = 0.0; break; }
    res = min(res, 14.0 * d / t);
    t *= 1.19;
  }
  for (int i = 0; i < 6; i++) {
    if (i >= uNCap) break;
    float d = raySeg(p, uSun, uCapA[i].xyz, uCapB[i].xyz);
    res = min(res, smoothstep(uCapA[i].w * 0.55, uCapA[i].w * 1.6, d));
  }
  for (int i = 0; i < 16; i++) {
    if (i >= uNLeaf) break;
    vec3 c = uLeaf[i].xyz - p;
    float t2 = dot(c, uSun);
    if (t2 < 0.004) continue;
    float d = length(c - uSun * t2);
    res = min(res, mix(1.0, smoothstep(uLeaf[i].w * 0.4, uLeaf[i].w * 1.1, d), 0.85));
  }
  // the maple's leaf clusters: dappled, with gaps where the light comes through
  for (int i = 0; i < 14; i++) {
    if (i >= uNClus) break;
    vec3 c = uClus[i].xyz - p;
    float t2 = dot(c, uSun);
    if (t2 < 0.0) continue;
    vec3 x = p + uSun * t2;
    float d = length(x - uClus[i].xyz) / uClus[i].w;
    if (d > 1.0) continue;
    float gaps = fbm(x.xz * 26.0 + x.y * 11.0 + vec2(sin(uTime * 0.7 + float(i)), cos(uTime * 0.53)) * 0.25);
    res *= 1.0 - 0.78 * smoothstep(0.38, 0.62, gaps) * smoothstep(1.0, 0.6, d);
  }
  return clamp(res, 0.0, 1.0);
}
vec3 skyLight(vec3 n){ return mix(uGnd, uSky, n.y * 0.5 + 0.5); }
`;

const VS_GRAVEL = COMMON + `
in vec2 aUV;
out vec3 vP;
out vec2 vUV;
void main(){
  vUV = aUV;
  float h = textureLod(uH, aUV, 0.0).r;
  vP = vec3((aUV - 0.5) * BED, h).xzy;
  gl_Position = uVP * vec4(vP, 1.0);
}`;

const FS_GRAVEL = COMMON + `
in vec3 vP;
in vec2 vUV;
out vec4 oC;
// crushed granite, 2–4 mm grains: white feldspar, grey quartz, a little black mica, a few warm grains
void grain(vec2 xz, float fade, out vec3 alb, out vec3 nTilt, out float glint, out float crev){
  vec2 p = xz / 0.0032;
  vec2 i = floor(p), f = fract(p);
  float d1 = 9.0, d2 = 9.0; vec2 id = vec2(0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y), o = hash22(i + g) * 0.85 + 0.075;
    float d = length(g + o - f);
    if (d < d1) { d2 = d1; d1 = d; id = i + g; } else if (d < d2) d2 = d;
  }
  float r = hash12(id), r2 = hash12(id + 17.3);
  vec3 c = r < 0.48 ? vec3(0.7, 0.69, 0.66) : r < 0.80 ? vec3(0.5, 0.5, 0.51) : r < 0.95 ? vec3(0.62, 0.57, 0.5) : vec3(0.2, 0.2, 0.21);
  c *= 0.86 + 0.28 * r2;
  alb = mix(vec3(0.6, 0.59, 0.56), c, fade);
  vec2 tilt = (hash22(id + 3.1) - 0.5) * 0.9 * fade;
  nTilt = vec3(tilt.x, 0.0, tilt.y);
  glint = (r < 0.48 || r > 0.95) ? fade * 0.5 : 0.0;
  crev = mix(1.0, smoothstep(0.0, 0.16, d2 - d1), fade);
}
void main(){
  vec2 e = vec2(1.0 / RES.x, 0.0), e2 = vec2(0.0, 1.0 / RES.y);
  float hl = texture(uH, vUV - e).r, hr = texture(uH, vUV + e).r, hd = texture(uH, vUV - e2).r, hu = texture(uH, vUV + e2).r;
  vec4 H = texture(uH, vUV);
  float mat = H.b;
  vec3 n = normalize(vec3(-(hr - hl) / (2.0 * CELL), 1.0, -(hu - hd) / (2.0 * CELL)));
  vec3 V = normalize(uEye - vP);
  float px = length(fwidth(vP.xz));
  float fade = 1.0 - smoothstep(0.0015, 0.004, px);
  vec3 alb, tilt; float glint, crev;
  grain(vP.xz, fade, alb, tilt, glint, crev);
  // in the bottom of a groove the gravel is a shade darker and coarser: fines settle, light is shared
  float hb = textureLod(uH, vUV, 3.0).r, hb2 = textureLod(uH, vUV, 5.0).g;
  float ao = clamp(1.0 + 22.0 * (H.r - hb), 0.62, 1.08) * clamp(1.0 - 5.0 * max(hb2 - H.r - 0.004, 0.0), 0.55, 1.0);
  vec3 col;
  float sh = sunShadow(vP + n * 0.0015);
  if (mat > 1.5) {
    // moss: a velvet of tiny shoots, brighter where the light skims it
    float m = fbm(vP.xz * 60.0), m2 = vnoise(vP.xz * 1400.0), m3 = fbm(vP.xz * 9.0);
    vec3 mc = mix(vec3(0.035, 0.07, 0.018), vec3(0.11, 0.16, 0.035), m) * (0.6 + 0.7 * m2);
    mc = mix(mc, vec3(0.13, 0.13, 0.05), smoothstep(0.55, 0.75, m3) * 0.5);   // drier, browner patches
    vec3 nm = normalize(n + vec3(m2 - 0.5, 0.0, vnoise(vP.zx * 900.0) - 0.5) * 0.6);
    float wrap = max(0.0, (dot(nm, uSun) + 0.35) / 1.35);
    float sheen = pow(1.0 - max(dot(nm, V), 0.0), 3.0) * 0.35;
    col = mc * (uSunCol * wrap * sh + skyLight(nm) * ao) + uSunCol * sheen * sh * mc * 2.0;
  } else {
    vec3 ng = normalize(n + tilt);
    float diff = max(dot(ng, uSun), 0.0);
    // a rough, flat-ish granular surface: lit faces stay bright toward grazing light
    diff = mix(diff, max(dot(n, uSun), 0.0), 0.35);
    vec3 Hv = normalize(uSun + V);
    float sp = pow(max(dot(ng, Hv), 0.0), 380.0) * glint * 9.0;
    col = alb * crev * (uSunCol * diff * sh + skyLight(n) * ao * 0.9) + uSunCol * sp * sh;
  }
  // where the hand would take hold
  float cd = length(vP.xz - uCursor.xy) / uCursor.z;
  col += vec3(1.0, 0.95, 0.85) * uCursor.w * 0.05 * smoothstep(0.08, 0.0, abs(cd - 1.0));
  oC = vec4(col, 1.0);
}`;

// everything else: wall, timbers, veranda, stones, tree, tools
const VS_OBJ = COMMON + `
in vec3 aP; in vec3 aN; in vec3 aC; in vec3 aM;   // aM: material, u, v
out vec3 vP; out vec3 vN; out vec3 vC; out vec3 vM;
void main(){ vP = aP; vN = aN; vC = aC; vM = aM; gl_Position = uVP * vec4(aP, 1.0); }`;

const FS_OBJ = COMMON + `
in vec3 vP; in vec3 vN; in vec3 vC; in vec3 vM;
out vec4 oC;
void main(){
  vec3 n = normalize(vN);
  vec3 V = normalize(uEye - vP);
  if (dot(n, V) < 0.0) n = -n;
  int m = int(vM.x + 0.5);
  vec3 alb = vC;
  float rough = 1.0, spec = 0.0;
  vec2 uv = vM.yz;
  if (m == 1) {          // clay wall: earth plaster, stained by rain running down from the coping
    float st = fbm(vec2(vP.x * 3.0, vP.y * 0.6)) * 0.6 + fbm(vP.xy * 14.0) * 0.4;
    float drips = smoothstep(0.55, 0.9, fbm(vec2(vP.x * 22.0, vP.y * 1.2 + 3.0))) * smoothstep(0.4, 0.95, vP.y);
    float splash = smoothstep(0.16, 0.0, vP.y) * (0.5 + 0.5 * fbm(vP.xy * 30.0));
    alb = vec3(0.4, 0.3, 0.21) * (0.82 + 0.3 * st) * (1.0 - 0.25 * drips) * (1.0 - 0.3 * splash);
    alb *= 0.92 + 0.08 * vnoise(vP.xy * 400.0);
  } else if (m == 2) {   // roof tiles on the coping
    float rib = abs(fract(vP.x / 0.09) - 0.5);
    n = normalize(n + vec3((rib - 0.25) * 1.4, 0.0, 0.0) * step(0.5, n.y));
    alb = vec3(0.16, 0.16, 0.17) * (0.85 + 0.3 * vnoise(vP.xz * 60.0));
    spec = 0.25;
  } else if (m == 3) {   // weathered cedar edging
    float g = fbm(vec2(uv.x * 4.0, uv.y * 120.0));
    alb = vec3(0.36, 0.3, 0.25) * (0.7 + 0.5 * g);
  } else if (m == 4) {   // veranda boards, oiled
    float g = fbm(vec2(uv.x * 3.0, uv.y * 90.0));
    float seam = n.y > 0.5 ? smoothstep(0.0, 0.0025, abs(fract(uv.y / 0.12) - 0.5) * 0.12 - 0.0575) : 1.0;
    alb = vec3(0.30, 0.19, 0.11) * (0.75 + 0.45 * g) * (0.4 + 0.6 * seam);
    spec = 0.5; rough = 0.3;
  } else if (m == 5) {   // ground outside the bed: moss with dark river pebbles toward the edges
    float peb = smoothstep(0.2, 0.1, abs(length(max(abs(vP.xz) - BED * 0.5 - 0.07, 0.0)) - 0.12));
    vec2 cp = vP.xz / 0.028 + vec2(vnoise(vP.xz * 20.0), vnoise(vP.zx * 20.0)) * 0.8; vec2 ci = floor(cp); float pd = length(fract(cp) - 0.5 - (hash22(ci) - 0.5) * 0.35) * (0.8 + 0.4 * hash12(ci + 5.0));
    float pebble = smoothstep(0.42, 0.3, pd) * peb;
    vec3 moss = mix(vec3(0.03, 0.06, 0.016), vec3(0.09, 0.13, 0.03), fbm(vP.xz * 30.0)) * (0.7 + 0.6 * vnoise(vP.xz * 900.0));
    moss = mix(moss, vec3(0.1, 0.085, 0.06), smoothstep(0.5, 0.8, fbm(vP.xz * 3.0)) * 0.6);
    alb = mix(moss, vec3(0.1, 0.1, 0.11) * (0.6 + 0.6 * hash12(ci)), pebble);
    n = normalize(n + vec3(fract(cp) - 0.5, 0.0).xzy * pebble * 1.2);
    spec = pebble * 0.4;
  } else if (m == 6) {   // stone: a fine speckled granite or schist, lichen on the upper faces
    float sp = vnoise(vP.xz * 700.0 + vP.y * 300.0), coarse = fbm(vP.xz * 40.0 + vP.y * 25.0);
    alb = vC * (0.78 + 0.35 * coarse) * (0.85 + 0.3 * sp);
    float lichen = smoothstep(0.62, 0.72, fbm(vP.xz * 22.0 + vP.y * 9.0 + 3.0)) * smoothstep(0.3, 0.8, n.y);
    alb = mix(alb, vec3(0.62, 0.64, 0.5), lichen * 0.55);
    float mossy = smoothstep(0.55, 0.75, fbm(vP.xz * 9.0 + 1.0)) * smoothstep(0.55, 0.95, n.y) * smoothstep(0.02, 0.06, vP.y);
    alb = mix(alb, vec3(0.16, 0.26, 0.07), mossy * 0.8);
    n = normalize(n + (vec3(vnoise(vP.yz * 160.0), vnoise(vP.xz * 160.0), vnoise(vP.xy * 160.0)) - 0.5) * 0.35);
    spec = 0.12; rough = 0.6;
  } else if (m == 7) {   // tools: pale hinoki and bamboo, darkened where hands and gravel wear it
    alb = vC * (0.85 + 0.25 * fbm(vec2(uv.x * 3.0, uv.y * 60.0)));
    spec = 0.15;
  } else if (m == 8) {   // maple bark: smooth, grey-brown
    alb = vec3(0.24, 0.2, 0.17) * (0.8 + 0.4 * fbm(vP.xy * 60.0));
  }
  float sh = sunShadow(vP + n * 0.004);
  float diff = max(dot(n, uSun), 0.0);
  vec3 Hv = normalize(uSun + V);
  float s = spec * pow(max(dot(n, Hv), 0.0), mix(20.0, 160.0, 1.0 - rough)) * (0.04 + 0.96 * pow(1.0 - max(dot(n, V), 0.0), 5.0));
  // light bounced up off the pale gravel warms anything facing down or sideways near the bed
  vec3 bounce = uSunCol * 0.11 * max(-n.y * 0.6 + 0.4, 0.0) * smoothstep(0.6, 0.0, vP.y);
  vec3 col = alb * (uSunCol * diff * sh + skyLight(n) * 0.9 + bounce) + uSunCol * s * sh * 6.0;
  oC = vec4(col, 1.0);
}`;

// maple leaves, on the tree and loose: cut out of a quad, lit through when the sun is behind them
const VS_LEAF = COMMON + `
in vec3 aP; in vec2 aUV; in vec3 aN; in vec3 aC;
out vec3 vP; out vec2 vUV; out vec3 vN; out vec3 vC;
void main(){ vP = aP; vUV = aUV; vN = aN; vC = aC; gl_Position = uVP * vec4(aP, 1.0); }`;
const FS_LEAF = COMMON + `
in vec3 vP; in vec2 vUV; in vec3 vN; in vec3 vC;
out vec4 oC;
void main(){
  // a seven-lobed Japanese maple leaf
  vec2 p = vUV; p.y += 0.25;
  float a = atan(p.x, p.y), r = length(p);
  float lobes = 0.62 + 0.38 * pow(abs(cos(a * 3.5)), 0.6);
  float edge = lobes * smoothstep(3.0, 2.2, abs(a)) + 0.05 * sin(a * 40.0);
  float stem = step(abs(vUV.x), 0.02) * step(vUV.y, -0.2) * step(-0.75, vUV.y);
  if (r > edge * 0.78 && stem < 0.5) discard;
  vec3 n = normalize(vN);
  vec3 V = normalize(uEye - vP);
  if (dot(n, V) < 0.0) n = -n;
  float veins = smoothstep(0.03, 0.0, abs(fract(a / 0.898 + 0.5) - 0.5) * r * 2.0) * smoothstep(0.75, 0.1, r);
  vec3 alb = vC * (0.85 + 0.3 * vnoise(vUV * 6.0)) * (1.0 - 0.25 * veins);
  float sh = sunShadow(vP + n * 0.006);
  float front = max(dot(n, uSun), 0.0), back = max(-dot(n, uSun), 0.0);
  vec3 col = alb * (uSunCol * (front + back * 0.55 * vec3(1.0, 0.8, 0.5)) * sh + skyLight(n) * 0.8);
  oC = vec4(col, 1.0);
}`;

// beyond the wall: out-of-focus foliage and a little sky
const FS_BACK = `#version 300 es
precision highp float;
in vec2 v; out vec4 oC;
uniform vec3 uSky, uSunCol; uniform float uTime;
float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
void main(){
  float f = n2(v * vec2(6.0, 4.0) + uTime * 0.01) * 0.6 + n2(v * 15.0) * 0.4;
  vec3 leaf = mix(vec3(0.03, 0.06, 0.03), vec3(0.12, 0.18, 0.07), f) * (uSunCol * 0.5 + uSky);
  vec3 col = mix(leaf, uSky * 0.9, smoothstep(0.62, 0.8, f) * 0.4);
  oC = vec4(col, 1.0);
}`;

const VS_FS = `#version 300 es
in vec2 a; out vec2 v; void main(){ v = a * 0.5 + 0.5; gl_Position = vec4(a, 0.999, 1.0); }`;

const FS_POST = `#version 300 es
precision highp float;
in vec2 v; out vec4 oC;
uniform sampler2D uScene;
uniform float uExposure, uTime, uBloom;
uniform vec2 uRes;
float h(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main(){
  vec3 c = texture(uScene, v).rgb;
  vec3 b = textureLod(uScene, v, 4.0).rgb * 0.5 + textureLod(uScene, v, 6.0).rgb * 0.5;
  c += max(b - 0.9, 0.0) * uBloom;
  c *= uExposure;
  float vig = 1.0 - 0.28 * pow(length((v - 0.5) * vec2(1.0, 0.8)) * 1.3, 2.2);
  c *= vig;
  c = aces(c);
  c = pow(c, vec3(1.0 / 2.2));
  c += (h(vec3(gl_FragCoord.xy, fract(uTime) * 61.0)) - 0.5) / 128.0;
  oC = vec4(c, 1.0);
}`;

// ---------------- the renderer ----------------
export function createRenderer(gl, S) {
  const P = {
    gravel: compile(gl, VS_GRAVEL, FS_GRAVEL, ['aUV']),
    obj: compile(gl, VS_OBJ, FS_OBJ, ['aP', 'aN', 'aC', 'aM']),
    leaf: compile(gl, VS_LEAF, FS_LEAF, ['aP', 'aUV', 'aN', 'aC']),
    back: compile(gl, VS_FS, FS_BACK, ['a']),
    post: compile(gl, VS_FS.replace('0.999', '0.0'), FS_POST, ['a']),
  };

  // the height texture: r surface, g occluder, b material
  const hTex = texture(gl, NX, NZ, { internal: gl.RGBA16F, format: gl.RGBA, type: gl.FLOAT, mips: true });
  let packBuf = new Float32Array(NX * NZ * 4);
  function uploadHeights(full) {
    const R = full ? { i0: 0, j0: 0, i1: NX - 1, j1: NZ - 1 } : S.dirty;
    if (!R) return;
    S.dirty = null;
    const w = R.i1 - R.i0 + 1, h = R.j1 - R.j0 + 1;
    if (w <= 0 || h <= 0) return;
    const buf = packBuf.subarray(0, w * h * 4);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = (R.i0 + i) + (R.j0 + j) * NX, o = (i + j * w) * 4, m = S.mat[k];
      const surf = m === MAT.MOSS ? S.top[k] : S.h[k];
      buf[o] = surf;
      buf[o + 1] = m ? Math.max(S.top[k], S.h[k]) : S.h[k];
      buf[o + 2] = m;
      buf[o + 3] = 0;
    }
    gl.bindTexture(gl.TEXTURE_2D, hTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, R.i0, R.j0, w, h, gl.RGBA, gl.FLOAT, buf);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  // the gravel grid: a vertex every two cells
  const GX = NX / 2 + 1, GZ = NZ / 2 + 1;
  const gUV = new Float32Array(GX * GZ * 2);
  for (let j = 0; j < GZ; j++) for (let i = 0; i < GX; i++) { const o = (i + j * GX) * 2; gUV[o] = i / (GX - 1); gUV[o + 1] = j / (GZ - 1); }
  const gIdx = new Uint32Array((GX - 1) * (GZ - 1) * 6);
  let q = 0;
  for (let j = 0; j < GZ - 1; j++) for (let i = 0; i < GX - 1; i++) {
    const a = i + j * GX, b = a + 1, c = a + GX, d = c + 1;
    gIdx[q++] = a; gIdx[q++] = c; gIdx[q++] = b; gIdx[q++] = b; gIdx[q++] = c; gIdx[q++] = d;
  }
  const gVao = gl.createVertexArray();
  gl.bindVertexArray(gVao);
  const gb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, gb); gl.bufferData(gl.ARRAY_BUFFER, gUV, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const gi = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gi); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, gIdx, gl.STATIC_DRAW);
  gl.bindVertexArray(null);

  // meshes with position, normal, colour and (material, u, v)
  function meshVao(stride, layout) {
    const vao = gl.createVertexArray(), buf = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    let off = 0;
    layout.forEach((n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride * 4, off * 4); off += n; });
    gl.bindVertexArray(null);
    return { vao, buf, n: 0 };
  }
  const staticMesh = meshVao(12, [3, 3, 3, 3]);
  const dynMesh = meshVao(12, [3, 3, 3, 3]);
  const stoneMesh = meshVao(12, [3, 3, 3, 3]);
  const leafMesh = meshVao(11, [3, 2, 3, 3]);
  function upload(mesh, data, usage) {
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    mesh.n = data.length / (mesh === leafMesh ? 11 : 12);
  }

  let scene = null, sceneW = 0, sceneH = 0;
  const R = {
    hTex, uploadHeights,
    setStatic(data) { upload(staticMesh, data, gl.STATIC_DRAW); },
    setDynamic(data) { upload(dynMesh, data, gl.DYNAMIC_DRAW); },
    setStones(data) { upload(stoneMesh, data, gl.DYNAMIC_DRAW); },
    setLeaves(data) { upload(leafMesh, data, gl.DYNAMIC_DRAW); },
    resize(w, h, scale) {
      const sw = Math.max(1, Math.round(w * scale)), sh = Math.max(1, Math.round(h * scale));
      if (scene && sw === sceneW && sh === sceneH) return;
      if (scene) scene.free();
      scene = target(gl, sw, sh, { float: true, depth: true, mips: true });
      sceneW = sw; sceneH = sh;
    },
    draw(V, dest, outW, outH) {
      // V: { vp, eye, sun, sunCol, sky, gnd, time, caps, leaves, clusters, cursor, steps, exposure }
      const setCommon = (p) => {
        const U = p.U;
        gl.useProgram(p.p);
        if (U.uVP) gl.uniformMatrix4fv(U.uVP, false, V.vp);
        if (U.uEye) gl.uniform3fv(U.uEye, V.eye);
        if (U.uSun) gl.uniform3fv(U.uSun, V.sun);
        if (U.uSunCol) gl.uniform3fv(U.uSunCol, V.sunCol);
        if (U.uSky) gl.uniform3fv(U.uSky, V.sky);
        if (U.uGnd) gl.uniform3fv(U.uGnd, V.gnd);
        if (U.uTime) gl.uniform1f(U.uTime, V.time);
        if (U.uSteps) gl.uniform1f(U.uSteps, V.steps);
        if (U.uCursor) gl.uniform4fv(U.uCursor, V.cursor);
        if (U.uNCap) { gl.uniform1i(U.uNCap, V.nCap); if (V.nCap) { gl.uniform4fv(U.uCapA, V.capA); gl.uniform4fv(U.uCapB, V.capB); } }
        if (U.uNLeaf) { gl.uniform1i(U.uNLeaf, V.leafN); if (V.leafN) gl.uniform4fv(U.uLeaf, V.leafSh); }
        if (U.uNClus) { gl.uniform1i(U.uNClus, V.clusN); if (V.clusN) gl.uniform4fv(U.uClus, V.clus); }
        if (U.uH) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, hTex); gl.uniform1i(U.uH, 0); }
      };
      gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fbo);
      gl.viewport(0, 0, sceneW, sceneH);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      // backdrop at the far plane
      gl.depthMask(false);
      gl.useProgram(P.back.p);
      gl.uniform3fv(P.back.U.uSky, V.sky); gl.uniform3fv(P.back.U.uSunCol, V.sunCol); gl.uniform1f(P.back.U.uTime, V.time);
      fullscreen(gl);
      gl.depthMask(true);
      // gravel
      setCommon(P.gravel);
      gl.bindVertexArray(gVao);
      gl.drawElements(gl.TRIANGLES, gIdx.length, gl.UNSIGNED_INT, 0);
      // the rest
      setCommon(P.obj);
      if (staticMesh.n) { gl.bindVertexArray(staticMesh.vao); gl.drawArrays(gl.TRIANGLES, 0, staticMesh.n); }
      if (stoneMesh.n) { gl.bindVertexArray(stoneMesh.vao); gl.drawArrays(gl.TRIANGLES, 0, stoneMesh.n); }
      if (dynMesh.n) { gl.bindVertexArray(dynMesh.vao); gl.drawArrays(gl.TRIANGLES, 0, dynMesh.n); }
      setCommon(P.leaf);
      if (leafMesh.n) { gl.bindVertexArray(leafMesh.vao); gl.drawArrays(gl.TRIANGLES, 0, leafMesh.n); }
      gl.bindVertexArray(null);
      gl.disable(gl.DEPTH_TEST);
      // tone-map into the destination
      gl.bindTexture(gl.TEXTURE_2D, scene.tex);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.bindFramebuffer(gl.FRAMEBUFFER, dest);
      gl.viewport(0, 0, outW, outH);
      gl.useProgram(P.post.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, scene.tex); gl.uniform1i(P.post.U.uScene, 0);
      gl.uniform1f(P.post.U.uExposure, V.exposure);
      gl.uniform1f(P.post.U.uTime, V.time);
      gl.uniform1f(P.post.U.uBloom, 0.35);
      gl.uniform2f(P.post.U.uRes, outW, outH);
      fullscreen(gl);
    },
  };
  uploadHeights(true);
  return R;
}

// ---------------- geometry builders ----------------
export function Builder() {
  const a = [];
  const B = {
    a,
    v(p, n, c, m, u = 0, w = 0) { a.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], m, u, w); },
    tri(p0, p1, p2, c, m, uv0 = [0, 0], uv1 = [0, 0], uv2 = [0, 0], n) {
      if (!n) {
        const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2], vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
        n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
        const l = Math.hypot(...n) || 1; n = n.map(x => x / l);
      }
      B.v(p0, n, c, m, ...uv0); B.v(p1, n, c, m, ...uv1); B.v(p2, n, c, m, ...uv2);
    },
    quad(p0, p1, p2, p3, c, m, uvScale = [1, 1]) {
      B.tri(p0, p1, p2, c, m, [0, 0], [uvScale[0], 0], [uvScale[0], uvScale[1]]);
      B.tri(p0, p2, p3, c, m, [0, 0], [uvScale[0], uvScale[1]], [0, uvScale[1]]);
    },
    // an oriented box: centre, half sizes along its own axes, axes as unit vectors
    box(c, hs, ax, ay, az, col, m) {
      const P = (sx, sy, sz) => [0, 1, 2].map(k => c[k] + ax[k] * hs[0] * sx + ay[k] * hs[1] * sy + az[k] * hs[2] * sz);
      const faces = [
        [P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1)], [P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1)],
        [P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1)], [P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1)],
        [P(1, -1, 1), P(1, -1, -1), P(1, 1, -1), P(1, 1, 1)], [P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1)],
      ];
      const len = [hs[0] * 2, hs[2] * 2];
      for (const f of faces) B.quad(f[0], f[1], f[2], f[3], col, m, [len[0], len[1]]);
    },
    // a tapered cylinder from p0 (radius r0) to p1 (radius r1)
    cyl(p0, p1, r0, r1, col, m, seg = 10) {
      const d = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], L = Math.hypot(...d);
      const t = d.map(x => x / L);
      let u = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      let x = [u[1] * t[2] - u[2] * t[1], u[2] * t[0] - u[0] * t[2], u[0] * t[1] - u[1] * t[0]];
      const xl = Math.hypot(...x); x = x.map(v => v / xl);
      const y = [t[1] * x[2] - t[2] * x[1], t[2] * x[0] - t[0] * x[2], t[0] * x[1] - t[1] * x[0]];
      for (let s = 0; s < seg; s++) {
        const a0 = s / seg * Math.PI * 2, a1 = (s + 1) / seg * Math.PI * 2;
        const n0 = [0, 1, 2].map(k => x[k] * Math.cos(a0) + y[k] * Math.sin(a0)), n1 = [0, 1, 2].map(k => x[k] * Math.cos(a1) + y[k] * Math.sin(a1));
        const q00 = [0, 1, 2].map(k => p0[k] + n0[k] * r0), q01 = [0, 1, 2].map(k => p0[k] + n1[k] * r0);
        const q10 = [0, 1, 2].map(k => p1[k] + n0[k] * r1), q11 = [0, 1, 2].map(k => p1[k] + n1[k] * r1);
        B.v(q00, n0, col, m, s / seg, 0); B.v(q01, n1, col, m, (s + 1) / seg, 0); B.v(q11, n1, col, m, (s + 1) / seg, L);
        B.v(q00, n0, col, m, s / seg, 0); B.v(q11, n1, col, m, (s + 1) / seg, L); B.v(q10, n0, col, m, s / seg, L);
      }
    },
    f32() { return new Float32Array(a); },
  };
  return B;
}
