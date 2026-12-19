// Waterfall renderer. The viewer stands still, so the gorge (terrain.js) is ray-marched once, a few tiles a
// frame, into sunlit and skylit layers that sharpen over the first seconds; a second set holds what the
// water mirrors. Everything that moves is drawn live over it: ~49,000 parcels of water falling and breaking
// on the same rock, a wave and foam simulation of the pool, ferns in the draught, mist and shafts of light.
import { compile, texture, target, fullscreen } from '../../core/gl.js';
import { M4 } from '../../core/mesh.js';
import { NOISE, TERRAIN, LIP, POOL } from './terrain.js';

const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
`;
const VS = HEAD + `in vec2 a; out vec2 v; void main(){ v = a * 0.5 + 0.5; gl_Position = vec4(a, 0.0, 1.0); }`;
const CAM = `
uniform vec3 uEye, uR, uU, uF; uniform vec2 uTan;
vec3 rayDir(vec2 uv){ vec2 q = (uv * 2.0 - 1.0) * uTan; return normalize(uF + uR * q.x + uU * q.y); }
vec2 projDir(vec3 d){ float z = max(dot(d, uF), 1e-3); return vec2(dot(d, uR), dot(d, uU)) / (z * uTan) * 0.5 + 0.5; }
float clipZ(float dist, vec3 rd){ float z = dist * dot(rd, uF); return (80.1 / 79.9 - 16.0 / (79.9 * z)) * 0.5 + 0.5; }   // near 0.1, far 80
`;
const LIGHT = `
uniform vec3 uSun, uSunCol, uSky; uniform float uTime;
// sun through a canopy that stirs: gaps seen along the light
float dapple(vec3 p){
  vec3 s1 = normalize(cross(uSun, vec3(0,0,1))), s2 = cross(uSun, s1);
  vec2 q = vec2(dot(p, s1), dot(p, s2));
  q += 0.05 * vec2(sin(uTime * 0.6 + q.y * 2.0), cos(uTime * 0.47 + q.x * 2.0));
  return smoothstep(0.33, 0.62, n2(q * 0.75 + 7.3) * 0.7 + n2(q * 2.3 + 1.7) * 0.3);
}
`;

// ---------------- the gorge, ray-marched ----------------
const BAKE = HEAD + NOISE + TERRAIN + CAM + `
in vec2 v;
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; layout(location=2) out vec4 o2;
uniform vec2 uJit; uniform int uMode; uniform vec3 uSun;
float shadow(vec3 p){
  float r = 1.0, t = 0.04;
  for (int i = 0; i < 44; i++){ float d = map(p + uSun * t); r = min(r, 10.0 * d / t); t += clamp(d * 0.7, 0.03, 0.5); if (r < 0.01 || t > 11.0) break; }
  return smoothstep(0.0, 1.0, clamp(r, 0.0, 1.0));
}
float ao(vec3 p, vec3 n){
  float s = 0.0, w = 1.0;
  for (int i = 1; i <= 6; i++){ float h = 0.05 * float(i * i); s += w * max(h - map(p + n * h), 0.0) / h; w *= 0.8; }
  return clamp(1.0 - s * 0.3, 0.0, 1.0);
}
float mossAt(vec3 p, vec3 n){
  float m = smoothstep(0.25, 0.68, n.y + 0.95 * (fbm3(p * 1.5 + 3.0) - 0.47));
  m *= smoothstep(0.08, 0.3, p.y + 0.15 * n3(p * 4.0));
  m *= smoothstep(0.65, 1.35, abs(p.x) + 0.35 * n3(p * 2.0) + smoothstep(2.2, 3.2, p.z) * 2.0);
  return m;
}
void main(){
  if (uMode == 2){                                          // the bed seen from above
    vec3 p = vec3(${POOL.x0}.0 + v.x * ${POOL.size}.0, 3.0, ${POOL.z0}.0 + v.y * ${POOL.size}.0);
    for (int i = 0; i < 160; i++){ float d = mapBase(p); if (d < 0.9) d = map(p); if (d < 0.004 || p.y < -2.0) break; p.y -= d * 0.5; }
    o0 = vec4(p.y, 0, 0, 1); o1 = o0; o2 = o0; return;
  }
  vec2 uv = v + uJit;
  vec3 ro = uEye, rd = rayDir(uv); float t0 = 0.0;
  if (uMode == 1){                                          // what the still pool mirrors
    if (rd.y > -0.002) { o0 = o1 = vec4(0); o2 = vec4(60); return; }
    t0 = -ro.y / rd.y; ro += rd * t0; rd.y = -rd.y;
  }
  float t = uMode == 1 ? 0.0 : 0.3; bool hit = false;
  for (int i = 0; i < 230; i++){
    float d = map(ro + rd * t);
    if (d < 0.0009 * (t + t0) + 0.0005){ hit = true; break; }
    t += d * 0.5; if (t > 30.0) break;
  }
  if (!hit){
    // the wood behind: trunks and leaves dissolving into bright haze
    float az = atan(rd.x, -rd.z), el = rd.y;
    float f = fbm2(vec2(az * 9.0, el * 11.0)) * 0.6 + fbm2(vec2(az * 30.0, el * 34.0)) * 0.4;
    float leaves = smoothstep(0.38, 0.6, f + 0.25 * (el - 0.25));
    float tr = smoothstep(0.62, 0.7, n2(vec2(az * 26.0 + el * 1.2, 2.0))) * 0.7;
    float lum = mix(0.10, 0.75, smoothstep(0.42, 0.66, fbm2(vec2(az * 15.0 + 4.0, el * 16.0)) + 0.35 * (el - 0.2)));
    vec3 c = mix(vec3(0.75, 0.85, 0.55) * lum, vec3(0.05, 0.085, 0.03), leaves * 0.75);
    c = mix(c, vec3(0.04, 0.035, 0.03), tr * (1.0 - leaves * 0.6));
    o0 = vec4(c * 0.55, 1); o1 = vec4(c * 0.9, 1); o2 = vec4(34.0); return;
  }
  vec3 p = ro + rd * t; float px = 0.0012 * (t + t0);
  float what; map(p); what = gWhat;
  vec3 n = mapN(p, max(px, 0.0025)), nb = mapN(p, 0.06);
  float A = ao(p, nb), sh = dot(n, uSun) > -0.1 ? shadow(p + n * 0.012) : 0.0;
  // stone: dark basalt, stained and lichened
  float f1 = fbm3(p * 1.3), f2 = fbm3(p * 7.0 + 4.0), f3 = n3(p * 46.0);
  vec3 alb = mix(vec3(0.07, 0.066, 0.06), vec3(0.2, 0.185, 0.16), smoothstep(0.25, 0.75, f1 * 0.55 + f2 * 0.45));
  alb *= 0.72 + 0.5 * f3;
  alb = mix(alb, vec3(0.2, 0.125, 0.07), 0.45 * smoothstep(0.52, 0.72, n3(vec3(p.x * 2.2, p.y * 0.5, p.z * 2.0) + 8.0)));
  alb = mix(alb, vec3(0.34, 0.36, 0.29), 0.5 * smoothstep(0.62, 0.74, fbm3(p * 4.1 + 19.0)) * step(0.5, p.y));
  if (what > 0.5 && what < 1.5){                            // gravel, then leaf litter and soil on the banks
    vec2 c = floor(p.xz * 3.1);
    vec3 st = mix(vec3(0.15, 0.125, 0.09), vec3(0.28, 0.25, 0.2), n2(p.xz * 4.0)) * (0.65 + 0.5 * f3);
    vec3 so = mix(vec3(0.05, 0.035, 0.02), vec3(0.14, 0.085, 0.04), n3(p * 18.0));
    alb = mix(st, so, smoothstep(0.1, 0.45, p.y));
  }
  float rough = 0.6;
  if (what > 1.5){
    float b = n3(vec3(p.x * 16.0, p.y * 3.0, p.z * 16.0));
    alb = mix(vec3(0.035, 0.028, 0.02), vec3(0.15, 0.12, 0.09), b);
  }
  if (p.y < 0.0) alb = mix(alb, vec3(0.13, 0.13, 0.055), 0.35 * f1 + 0.15);   // a film of algae
  float m = what > 1.5 ? smoothstep(0.5, 0.75, fbm3(p * 2.0)) * 0.8 * smoothstep(9.0, 5.0, p.y) : mossAt(p, nb);
  float fz = n3(p * 70.0) * 0.6 + n3(p * 150.0) * 0.4;
  vec3 mc = mix(vec3(0.026, 0.048, 0.009), vec3(0.115, 0.175, 0.03), fz * (0.5 + 0.9 * fbm3(p * 3.0 + 1.0)));
  mc = mix(mc, vec3(0.2, 0.19, 0.04), 0.4 * smoothstep(0.5, 0.75, fbm3(p * 0.9 + 30.0)));
  alb = mix(alb, mc, m);
  vec3 jn = vec3(n3(p * 60.0), n3(p * 60.0 + 11.0), n3(p * 60.0 + 23.0)) - 0.5;
  n = normalize(n + jn * (0.25 + 0.75 * m));
  // wet where the spray reaches and along the waterline
  float wet = max(smoothstep(2.8, 0.7, length(vec2(p.x, max(p.z - 1.0, 0.0))) + 0.6 * f1), smoothstep(0.28, 0.06, p.y + 0.1 * f2));
  wet *= (1.0 - 0.7 * m) * smoothstep(-1.5, -0.9, p.z); if (p.y < 0.0) wet = 0.0;
  alb *= 1.0 - 0.45 * wet;
  float nl = max(dot(n, uSun), 0.0);
  nl = mix(nl, max((dot(n, uSun) + 0.35) / 1.35, 0.0), m);     // moss lets light through its tips
  vec3 h = normalize(uSun - rd); float gl = mix(14.0, 130.0, wet);
  float fre = 0.03 + 0.5 * pow(1.0 - max(dot(-rd, n), 0.0), 5.0);
  float spec = wet * pow(max(dot(n, h), 0.0), gl) * 1.4 + (1.0 - wet) * 0.0;
  vec3 r = reflect(rd, n);
  o0 = vec4(alb * nl * sh + spec * sh * vec3(0.9), 1);
  float up = 0.5 + 0.5 * n.y;
  vec3 amb = mix(vec3(0.16, 0.2, 0.1), vec3(1.0), up * up) * A * (0.4 + 0.6 * A);
  o1 = vec4(alb * amb + wet * fre * A * smoothstep(-0.1, 0.8, r.y) * vec3(0.9, 1.0, 1.0), 1);
  o2 = vec4(t + t0);
  if (uMode == 3){ o0 = vec4(p, m); o1 = vec4(nb, what); o2 = vec4(t, sh, A, 1); }
}`;

const LIT = HEAD + NOISE + CAM + LIGHT + `
in vec2 v; out vec4 o; uniform sampler2D uB0, uB1, uB2; uniform bool uMirror;
void main(){
  float d = texelFetch(uB2, ivec2(gl_FragCoord.xy), 0).r;
  vec3 rd = rayDir(v), p = uEye + rd * d;
  if (uMirror && rd.y < 0.0) p.y = -p.y;
  float dp = d > 30.0 ? 0.8 : dapple(p);
  o = vec4(texture(uB0, v).rgb * uSunCol * dp + texture(uB1, v).rgb * uSky, d);
  gl_FragDepth = clamp(clipZ(max(d, 0.11), rd), 0.0, 1.0);
}`;

// ---------------- ferns, grass, leaves ----------------
const FROND_VS = HEAD + NOISE + LIGHT + `
layout(location=0) in vec4 aPos; layout(location=1) in vec4 aDir; layout(location=2) in vec4 aCol;
uniform mat4 uVP; uniform vec2 uJit; uniform bool uMirror; uniform vec3 uEye;
out vec2 q; out vec3 vN, vP; flat out vec4 vC; flat out float vKind;
void main(){
  float t = float(gl_VertexID / 2) / 10.0, s = float(gl_VertexID % 2) * 2.0 - 1.0;
  float kind = aDir.w, len = aPos.w;
  // the fall drags air with it: a steady flutter near the plunge, slow breaths elsewhere
  float near = exp(-length(aPos.xyz - vec3(0.0, 1.0, 1.0)) * 0.45);
  float w = sin(uTime * 0.9 + aPos.x * 0.8 + aCol.x * 6.3) * 0.5 + sin(uTime * 2.3 + aCol.x * 40.0) * 0.22 + near * sin(uTime * 6.1 + aCol.x * 50.0) * 0.8;
  float yaw = aDir.x + w * 0.05, p = aDir.y + w * 0.05, b = aDir.z;
  float a = p - b * t;
  float run = (sin(p) - sin(a)) / b, rise = (cos(a) - cos(p)) / b;
  vec3 f = vec3(cos(yaw), 0.0, sin(yaw)), side = vec3(-f.z, 0.0, f.x);
  float wid = kind < 0.5 ? 0.17 : kind < 1.5 ? 0.018 : kind < 2.5 ? 0.2 : 0.06;
  float roll = (aCol.x - 0.5) * 1.2;
  vec3 tang = f * cos(a) + vec3(0, sin(a), 0), nn = cross(side, tang);
  vec3 sd = side * cos(roll) + nn * sin(roll);
  vec3 P = aPos.xyz + (f * run + vec3(0, rise, 0)) * len + sd * s * wid * len;
  vP = P; vN = normalize(cross(sd, tang)); q = vec2(t, s); vC = aCol; vKind = kind;
  if (uMirror) P.y = -P.y;
  gl_Position = uVP * vec4(P, 1.0); gl_Position.xy += uJit * gl_Position.w;
}`;
const FROND_FS = HEAD + NOISE + LIGHT + `
in vec2 q; in vec3 vN, vP; flat in vec4 vC; flat in float vKind; out vec4 o; uniform vec3 uEye; uniform bool uMirror;
void main(){
  if (vP.y < 0.0) discard;
  float t = q.x, s = abs(q.y), vein = 0.0;
  if (vKind < 0.5){                                         // a fern frond, pinna by pinna
    float e = pow(1.0 - t, 0.75) * smoothstep(0.0, 0.16, t - 0.04);
    float f = fract((t - s * 0.07) * 21.0 + (q.y > 0.0 ? 0.5 : 0.0)) - 0.5, r = s / max(e, 1e-3);
    if (s > 0.03 * (1.0 - t) + 0.008 && (r > 1.0 || abs(f) > 0.44 * sqrt(1.0 - r) + 0.04)) discard;
    vein = smoothstep(0.12, 0.0, abs(f)) * 0.3;
  } else if (vKind < 1.5){ if (s > 1.0 - t * t) discard; }
  else if (vKind < 2.5){                                    // a twig with alternate leaves
    float f = fract((t - s * 0.06) * 7.0 + (q.y > 0.0 ? 0.5 : 0.0)) - 0.5, e = 1.0 - 0.45 * t;
    float r = s / e;
    if (s > 0.02 && (r > 1.0 || r < 0.06 || abs(f) > 0.46 * sin(3.1416 * pow(r, 0.75)))) discard;
    vein = smoothstep(0.05, 0.0, abs(f)) * 0.5;
  } else { if (s > (1.0 - t) * (0.35 + 0.65 * n2(vec2(t * 24.0, vC.x * 90.0 + q.y * 3.0)))) discard; }
  vec3 V = normalize(uEye - vP), N = normalize(vN); if (dot(N, V) < 0.0) N = -N;
  float nl = dot(N, uSun);
  vec3 alb = mix(vec3(0.035, 0.085, 0.014), vec3(0.11, 0.17, 0.025), vC.w) * (0.7 + 0.5 * h11(vC.x * 91.0)) * (1.0 + vein);
  if (vKind > 2.5) alb = vec3(0.06, 0.085, 0.018) * (0.6 + 0.8 * vC.w);
  if (vC.w > 0.965) alb = vec3(0.17, 0.095, 0.03);          // the odd dead one
  float sh = vC.y * dapple(vP), root = mix(0.45, 1.0, smoothstep(0.0, 0.5, t));
  vec3 c = alb * uSunCol * sh * max(nl, 0.0) + alb * vec3(1.5, 1.5, 0.45) * uSunCol * sh * max(-nl, 0.0) * 0.9;
  c += alb * uSky * vC.z * root * (0.65 + 0.35 * N.y) * 1.15;
  c += pow(max(dot(N, normalize(V + uSun)), 0.0), 24.0) * 0.05 * sh * uSunCol + uSky * 0.018 * vC.z * pow(1.0 - abs(dot(N, V)), 3.0);
  o = vec4(c, distance(uEye, uMirror ? vec3(vP.x, -vP.y, vP.z) : vP));
}`;
const TAA = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uCur, uHist; uniform float uK;
void main(){ ivec2 i = ivec2(gl_FragCoord.xy); vec4 c = texelFetch(uCur, i, 0), h = texelFetch(uHist, i, 0); o = mix(h, c, uK); }`;

// ---------------- falling water ----------------
const PW = 256, PH = 192;
const PART = HEAD + NOISE + TERRAIN + `
in vec2 v; layout(location=0) out vec4 oP; layout(location=1) out vec4 oV;
uniform sampler2D uP, uV; uniform float uDt, uT, uFlow, uSeed; uniform bool uInit; uniform vec4 uHandP;
void main(){
  ivec2 I = ivec2(gl_FragCoord.xy); float id = float(I.x + I.y * ${PW});
  vec3 r = vec3(h12(vec2(id, uSeed)), h12(vec2(id + 0.5, uSeed * 1.7 + 3.0)), h12(vec2(id * 1.3, uSeed * 2.3 + 7.0)));
  if (uInit){ oP = vec4(0, 20, 0, -r.x * 2.0); oV = vec4(0); return; }
  vec4 P = texelFetch(uP, I, 0), V = texelFetch(uV, I, 0);
  float own = h11(id * 0.731 + 2.0);                        // the flow decides how many parcels take part
  float dt = uDt;
  if (P.w < 0.0){
    P.w += dt;
    if (P.w >= 0.0){
      if (own > uFlow){ P = vec4(0, 20, 0, -0.5 - r.x); oP = P; oV = vec4(0); return; }
      float hw = 0.34 + 0.52 * uFlow, u = r.x * 2.0 - 1.0;
      u = u * (0.65 + 0.35 * u * u);
      float x = u * hw; x += 0.085 * sin(x * 10.0 + 1.0) + 0.035 * sin(x * 27.0);   // the lip gathers it into strands
      // surges arrive from upstream
      if (n2(vec2(x * 5.0, uT * 2.6)) < 0.34 + 0.3 * (1.0 - uFlow) && r.y > 0.25){ P.w = -0.05 - 0.1 * r.z; oP = P; oV = vec4(0); return; }
      P = vec4(x, LIP - 0.33 + 0.09 * r.y + 0.06 * sin(x * 4.0 + 0.6) - 0.12 * x * x, -0.95 + 0.25 * r.z, 1e-4);
      for (int i = 0; i < 3; i++) P.y += clamp(0.05 - map(P.xyz), 0.0, 0.1);
      V = vec4((r.z - 0.5) * 0.16, -0.1, 0.75 + 0.75 * uFlow + 0.25 * r.y * r.y, 0.0);
      P.xyz += V.xyz * dt * r.x;
    }
    oP = P; oV = V; return;
  }
  if (V.w > 1.5){                                           // struck the pool last step: throw up spray, or begin again
    if (r.x < 0.42 && V.w < 2.5){
      float a = r.y * 6.283, k = r.z * r.z;
      V = vec4(cos(a) * (0.25 + 1.8 * r.x), 0.5 + 2.1 * k, sin(a) * (0.25 + 1.8 * r.x) + 0.2, 1.0); P.y = 0.02; P.w = 1e-4;
    } else { P = vec4(0, 20, 0, -0.02 - 0.5 * r.y); V = vec4(0); }
    oP = P; oV = V; return;
  }
  P.w += dt;
  float drop = h11(id * 1.37);
  V.y -= 9.81 * dt;
  V.xyz -= V.xyz * length(V.xyz) * (V.w > 0.5 ? 0.16 : 0.012 + 0.05 * drop * drop) * dt;    // air drag, stronger on fine drops
  float tb = length(V.xyz) * 0.35;                          // the stream breaks up as it speeds up
  V.xyz += (r - 0.5) * vec3(1.0, 0.4, 1.0) * tb * sqrt(dt) * vec3(0.55, 1.2, 0.8);
  P.xyz += V.xyz * dt;
  float d = map(P.xyz);
  if (d < 0.03){
    vec3 n = mapN(P.xyz, 0.02); P.xyz += n * (0.032 - d);
    float vn = dot(V.xyz, n);
    if (vn < 0.0){
      V.xyz -= n * vn * (1.12 + 0.25 * r.x);
      V.xyz *= 1.0 - min(0.12 + 2.0 * dt, 0.6);
      V.xyz += (r - 0.5) * vec3(1.0, 0.5, 1.0) * min(-vn, 6.0) * 0.28 + vec3(0, 0, 0.02);
      if (-vn > 1.6 && r.y < 0.8) V.w = 1.0;                // a hard knock shatters it into spray
    }
  }
  vec3 hd = P.xyz - uHandP.xyz; float hl = length(hd);      // a hand held in the water
  if (uHandP.w > 0.0 && hl < uHandP.w){ vec3 n = hd / max(hl, 1e-3); P.xyz = uHandP.xyz + n * uHandP.w; V.xyz -= n * min(dot(V.xyz, n), 0.0) * 1.15; V.xyz *= 0.93; V.xyz += (r - 0.5) * 0.9; }
  if (P.y < 0.0){ P.y = 0.0; V.w = V.w > 0.5 ? 3.0 : 2.0; }
  if (P.w > 6.0 || (P.w > 0.9 && P.z < -0.5 && P.y > LIP - 0.5) || abs(P.x) > 7.0 || P.z > 12.0){ P = vec4(0, 20, 0, -r.x); V = vec4(0); }
  oP = P; oV = V;
}`;
const STREAK_VS = HEAD + NOISE + `
uniform sampler2D uP, uV; uniform mat4 uVP; uniform vec3 uEye; uniform vec2 uRes; uniform bool uMirror;
out vec2 q; flat out vec3 vI; out float vD;
const vec2 C[6] = vec2[6](vec2(-1,-1), vec2(1,-1), vec2(1,1), vec2(-1,-1), vec2(1,1), vec2(-1,1));
void main(){
  ivec2 I = ivec2(gl_InstanceID % ${PW}, gl_InstanceID / ${PW});
  vec4 P = texelFetch(uP, I, 0), V = texelFetch(uV, I, 0);
  gl_Position = vec4(2, 2, 2, 1);
  if (P.w < 0.0 || V.w > 1.5 || P.y > 19.0) return;
  float id = float(gl_InstanceID), k = h11(id * 1.37), k2 = h11(id * 0.51 + 4.0);
  bool spray = V.w > 0.5;
  float age = min(P.w, 1.4);
  float w = spray ? mix(0.0025, 0.007, k * k) : mix(0.008, 0.028, k * k) * (1.0 + 0.5 * age);
  vec3 half_ = V.xyz * (spray ? 0.009 : 0.022); half_ += normalize(V.xyz + 1e-4) * w;
  vec3 a = P.xyz - half_, b = P.xyz + half_;
  if (uMirror){ a.y = -a.y; b.y = -b.y; }
  vec4 A = uVP * vec4(a, 1), B = uVP * vec4(b, 1);
  vec2 sa = A.xy / A.w * uRes, sb = B.xy / B.w * uRes;
  vec2 dir = sb - sa; float L = length(dir); dir = L > 1e-3 ? dir / L : vec2(0, 1);
  float pw = w * uVP[1][1] * uRes.y / A.w, mw = max(pw, 1.1);   // never thinner than a pixel; fainter instead
  vec2 c = C[gl_VertexID]; vec4 G = c.y < 0.0 ? A : B;
  vec2 off = vec2(-dir.y, dir.x) * c.x * mw + dir * c.y * mw;
  G.xy += off / uRes * G.w; gl_Position = G;
  q = c; vD = distance(uEye, c.y < 0.0 ? a : b);
  float thick = spray ? 0.4 : mix(0.30, 0.13, k) * (0.3 + 0.7 * smoothstep(0.15, 0.75, age));
  vI = vec3(thick * pw / mw, 0.55 + 0.9 * k2, spray ? 1.0 : 0.0);
}`;
const STREAK_FS = HEAD + `
in vec2 q; flat in vec3 vI; in float vD; out vec4 o; uniform sampler2D uOp; uniform bool uMirror; uniform vec3 uSunCol, uSky;
void main(){
  float e = exp(-q.x * q.x * 3.2) * (1.0 - q.y * q.y); float a = vI.x * e;
  if (uMirror){ vec3 c = (uSky * 0.75 + uSunCol * 0.14) * vI.y; a = 1.0 - exp(-a * 1.3); o = vec4(c * a, a); return; }
  float d = texelFetch(uOp, ivec2(gl_FragCoord.xy), 0).a; if (vD > d + 0.06) discard;
  o = vec4(a, a * vI.y, a * vD, a * vI.z);
}`;

// ---------------- the pool ----------------
const WN = 384;
const WAVE = HEAD + NOISE + `
in vec2 v; out vec4 o; uniform sampler2D uW, uBed, uCur; uniform float uDt, uT, uFlow; uniform vec4 uHand; uniform vec4 uTap;
const float DX = ${(POOL.size / WN).toFixed(6)};
float H(ivec2 i, float own){ i = clamp(i, ivec2(0), ivec2(${WN - 1})); vec2 uv = (vec2(i) + 0.5) / ${WN}.0; return texture(uBed, uv).r > 0.0 ? own : texelFetch(uW, i, 0).r; }
void main(){
  ivec2 I = ivec2(gl_FragCoord.xy); vec4 c = texelFetch(uW, I, 0);
  if (texture(uBed, v).r > 0.02){ o = vec4(0); return; }
  float lap = H(I + ivec2(1,0), c.r) + H(I - ivec2(1,0), c.r) + H(I + ivec2(0,1), c.r) + H(I - ivec2(0,1), c.r) - 4.0 * c.r;
  float dep = clamp(-texture(uBed, v).r, 0.02, 0.6);
  float cc = 2.4 * dep + 0.25;                              // waves slow down in the shallows
  float vel = c.g + cc * lap / (DX * DX) * uDt;
  vel += lap * 0.10;                                        // the shortest ripples die first
  vec2 p = vec2(${POOL.x0}.0, ${POOL.z0}.0) + v * ${POOL.size}.0;
  float hd = length(p - uHand.xy) / uHand.z; vel += uHand.w * (exp(-hd * hd) - 0.45 * exp(-hd * hd * 0.3)) * uDt;
  float td = length(p - uTap.xy) / uTap.z; vel += uTap.w * exp(-td * td);
  float edge = smoothstep(0.0, 0.06, min(min(v.x, 1.0 - v.x), 1.0 - v.y));
  vel *= exp(-uDt * mix(6.0, 0.55, edge));
  float h = (c.r + vel * uDt) * (1.0 - uDt * 0.6);
  // foam rides the current and dissolves
  vec2 u = texture(uCur, v).rg * uFlow;
  u += 0.16 * vec2(n2(p * 1.6 + vec2(0, uT * 0.13)) - 0.5, n2(p * 1.6 + vec2(9, -uT * 0.11)) - 0.5);
  // the plunge wells up and spreads outward
  vec2 pl = p - vec2(0.0, 1.4); float pr = length(pl); u += pl / max(pr, 0.2) * 0.75 * uFlow * exp(-pr * pr * 0.22) * (0.5 + n2(pl * 2.5 + uT * 0.35));
  vec2 bv = v - u * uDt / ${POOL.size}.0;
  float foam = texture(uW, bv).b; foam *= exp(-uDt * (0.20 + 0.22 * smoothstep(0.3, 0.0, foam) + 0.5 * smoothstep(0.5, 1.5, foam)));
  o = vec4(clamp(h, -0.2, 0.2), clamp(vel, -3.0, 3.0), min(foam, 2.0), 1);
}`;
const HIT_VS = HEAD + NOISE + `uniform sampler2D uP, uV; flat out vec2 k;
void main(){
  ivec2 I = ivec2(gl_VertexID % ${PW}, gl_VertexID / ${PW}); vec4 P = texelFetch(uP, I, 0), V = texelFetch(uV, I, 0);
  gl_Position = vec4(2, 2, 2, 1); gl_PointSize = 1.0; if (V.w < 1.5 || P.w < 0.0) return;
  gl_Position = vec4((P.xz - vec2(${POOL.x0}.0, ${POOL.z0}.0)) / ${POOL.size}.0 * 2.0 - 1.0, 0, 1);
  bool big = V.w < 2.5; gl_PointSize = big ? 4.0 : 2.0; k = big ? vec2(0.055, 0.0085) : vec2(0.05, 0.004);
}`;
const HIT_FS = HEAD + `flat in vec2 k; out vec4 o; void main(){ vec2 d = gl_PointCoord * 2.0 - 1.0; float e = max(1.0 - dot(d, d), 0.0); o = vec4(0, -k.x * e, k.y * e, 0); }`;

// ---------------- mist and shafts of light ----------------
const VOL = HEAD + NOISE + CAM + LIGHT + `
in vec2 v; out vec4 o; uniform sampler2D uOp, uHist; uniform float uFlow, uFrame, uHaze, uK;
void main(){
  vec3 rd = rayDir(v); float D = min(texture(uOp, v).a, 30.0); if (rd.y < 0.0) D = min(D, -uEye.y / rd.y);
  float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uFrame * 0.61803);
  const int N = 18; float t0 = 3.0, dt = (max(D, 3.1) - t0) / float(N);
  vec3 L = vec3(0); float T = 1.0;
  float mu = dot(rd, uSun), ph = 0.35 + 1.1 * pow(0.5 + 0.5 * mu, 4.0);
  for (int i = 0; i < N; i++){
    vec3 p = uEye + rd * (t0 + (float(i) + j) * dt);
    vec3 q = (p - vec3(0.0, 0.15, 1.5)) / vec3(1.5, 1.25, 1.35);
    float n = n3(p * vec3(1.3, 1.0, 1.3) + vec3(0.05, -0.32, -0.28) * uTime) * 0.65 + n3(p * 3.1 + vec3(0.1, -0.6, -0.4) * uTime) * 0.35;
    float mist = exp(-dot(q, q)) * 0.42 * uFlow + exp(-max(p.y, 0.0) * 1.1) * exp(-0.06 * p.z * p.z) * 0.055 * uFlow;
    mist += 0.10 * uFlow * exp(-p.x * p.x * 0.9) * smoothstep(${LIP.toFixed(1)}, 0.0, p.y) * exp(-(p.z - 0.8) * (p.z - 0.8) * 2.0);
    float den = mist * smoothstep(0.25, 0.75, n) * 1.6 + uHaze * (0.006 + 0.03 * smoothstep(0.0, -7.0, p.z) + 0.006 * n);
    float a = 1.0 - exp(-den * dt);
    vec3 s = uSunCol * ph * dapple(p) * 0.75 * smoothstep(-2.2, 1.0, p.y - 0.3 * p.x) + uSky * 0.62;
    L += T * a * s; T *= 1.0 - a;
  }
  o = mix(texture(uHist, v), vec4(L, T), uK);
}`;

// ---------------- everything together ----------------
const COMP = HEAD + NOISE + CAM + LIGHT + `
in vec2 v; out vec4 o; uniform sampler2D uOp, uMir, uDens, uW, uCur, uBed; uniform float uFlow; uniform vec2 uRes; uniform vec2 uSunDir2;
vec2 ripple(vec2 p){                                         // gradient of small capillary ripples
  vec2 g = vec2(0); float e = 0.03;
  for (int i = 0; i < 2; i++){ float s = i == 0 ? 5.0 : 12.0, a = i == 0 ? 0.6 : 0.4; vec2 q = p * s; float b = n2(q);
    g += a * vec2(n2(q + vec2(0.12, 0)) - b, n2(q + vec2(0, 0.12)) - b) / 0.12; }
  return g;
}
float bubbles(vec2 p){ vec2 i = floor(p), f = p - i; float m = 1.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){ vec2 g = vec2(x, y); vec2 r = g + h22(i + g) - f; m = min(m, dot(r, r)); } return sqrt(m); }
void main(){
  vec4 op = texture(uOp, v); vec3 rd = rayDir(v), col = op.rgb;
  float tw = rd.y < 0.0 ? -uEye.y / rd.y : 1e3;
  if (tw < op.a - 0.004){
    vec3 P = uEye + rd * tw; vec2 w = (P.xz - vec2(${POOL.x0}.0, ${POOL.z0}.0)) / ${POOL.size}.0;
    float e = 1.0 / ${WN}.0; vec4 c = texture(uW, w);
    vec2 g = vec2(texture(uW, w + vec2(e, 0)).r - texture(uW, w - vec2(e, 0)).r, texture(uW, w + vec2(0, e)).r - texture(uW, w - vec2(0, e)).r) / (2.0 * ${(POOL.size / WN).toFixed(6)});
    float lap = texture(uW, w + vec2(2.0*e, 0)).r + texture(uW, w - vec2(2.0*e, 0)).r + texture(uW, w + vec2(0, 2.0*e)).r + texture(uW, w - vec2(0, 2.0*e)).r - 4.0 * c.r;
    vec2 u = texture(uCur, w).rg * uFlow; float sp = length(u);
    // fine texture carried along by the current, in two phases that hand over to each other
    float ph = uTime * 0.4, f0 = fract(ph), f1 = fract(ph + 0.5), k = abs(f0 * 2.0 - 1.0);
    vec2 q0 = P.xz - u * (f0 - 0.5) * 2.5, q1 = P.xz - u * (f1 - 0.5) * 2.5 + 3.7;
    float rough = 0.012 + 0.07 * min(sp, 1.0) + 0.10 * min(c.b, 1.0);
    vec2 drift = vec2(uTime * 0.03, uTime * 0.05);
    g = g * 0.85 + mix(ripple(q0 + drift), ripple(q1 + drift), k) * rough;
    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
    float cs = max(dot(-rd, N), 0.02), F = 0.02 + 0.98 * pow(1.0 - cs, 5.0); F = min(F, 0.85);
    vec3 R = reflect(rd, N); R.y = max(R.y, 0.01);
    vec2 ru = projDir(normalize(vec3(R.x, -R.y, R.z))); ru = mix(v, ru, 0.7);
    vec3 refl = texture(uMir, clamp(ru, 0.002, 0.998)).rgb;
    float dv = op.a - tw;
    vec2 off = vec2(-N.x, -N.z * 0.6) * 0.055 * min(dv, 1.0); vec4 rf = texture(uOp, v + off); if (rf.a < tw) rf = op;
    float path = max(rf.a - tw, 0.0), vd = path * -rd.y;
    float dp = dapple(P);
    vec3 under = rf.rgb * (1.0 + clamp(-lap * 90.0, -0.35, 1.2) * smoothstep(0.02, 0.2, vd) * (0.25 + 0.75 * dp));   // caustics
    vec3 Tr = exp(-path * vec3(0.80, 0.27, 0.32));
    under = under * Tr + vec3(0.016, 0.062, 0.056) * (uSky * 0.8 + uSunCol * 0.22 * dp) * (1.0 - Tr);
    col = mix(under, refl, F);
    vec3 H = normalize(uSun - rd); col += uSunCol * dp * pow(max(dot(N, H), 0.0), 420.0) * 5.0 * smoothstep(0.0, 0.08, dv);
    // foam: dense and white at the plunge, then rafts of bubbles and lace
    float fo = c.b; 
    float b0 = bubbles(q0 * 24.0) * 0.6 + bubbles(q0 * 55.0) * 0.4, b1 = bubbles(q1 * 24.0) * 0.6 + bubbles(q1 * 55.0) * 0.4;
    float lace = mix(b0, b1, k), big = n2(P.xz * 2.2 - u * uTime * 0.0 + 4.0);
    float fa = 0.8 * smoothstep(0.6, 1.25, lace * 0.95 + fo * 0.85 + (big - 0.5) * 0.25 * step(0.02, fo)) * smoothstep(0.015, 0.2, fo);
    fa = max(fa, smoothstep(0.35, 1.7, fo + (lace - 0.5) * 0.7 + (big - 0.5) * 0.5)) * 0.88;
    vec3 fc = vec3(0.86, 0.9, 0.88) * (uSky * 0.72 + uSunCol * 0.42 * dp) * (0.75 + 0.25 * N.y + g.y * 0.35);
    col = mix(col, fc, fa);
  }
  // the fall: light is lost as it works into the white water from the sunny side
  vec4 d = texture(uDens, v);
  if (d.r > 1e-3){
    float a = 1.0 - exp(-d.r * 1.15), sh = 0.0, st = 0.011 * uRes.y / uRes.x;
    for (int i = 1; i <= 4; i++) sh += texture(uDens, v + uSunDir2 * float(i) * 0.011).r;
    float dist = d.b / d.r; vec3 p = uEye + rd * dist;
    float body = d.g / d.r, lit = exp(-sh * 0.14);
    vec3 c = vec3(0.90, 0.95, 0.97) * (uSky * (0.5 + 0.45 * exp(-sh * 0.07)) + uSunCol * 0.62 * lit * mix(0.35, 1.0, dapple(p))) * mix(1.0, body, 0.75);
    c = mix(c * vec3(0.74, 0.9, 0.93), c, smoothstep(0.1, 1.6, d.r));      // thin water is clearer, a little green
    col = mix(col, c, a);
  }
  o = vec4(col, op.a);
}`;
const LEAF_VS = HEAD + `layout(location=0) in vec4 aP; layout(location=1) in vec4 aQ; uniform mat4 uVP; uniform vec3 uEye; out vec2 q; out vec3 vP; flat out vec4 vQ;
const vec2 C[6] = vec2[6](vec2(-1,-1), vec2(1,-1), vec2(1,1), vec2(-1,-1), vec2(1,1), vec2(-1,1));
void main(){ q = C[gl_VertexID]; float cy = cos(aQ.x), sy = sin(aQ.x), ct = cos(aQ.y), st = sin(aQ.y);
  vec3 ax = vec3(cy, 0, sy), ay = vec3(-sy * ct, st, cy * ct); vP = aP.xyz + (ax * q.x * 0.62 + ay * q.y) * aP.w; vP.y += 0.012 * q.x * q.x * step(abs(aQ.y), 0.01); vQ = aQ; gl_Position = uVP * vec4(vP, 1); }`;
const LEAF_FS = HEAD + NOISE + LIGHT + `in vec2 q; in vec3 vP; flat in vec4 vQ; out vec4 o; uniform sampler2D uOp; uniform vec3 uEye;
void main(){
  if (distance(vP, uEye) > texelFetch(uOp, ivec2(gl_FragCoord.xy), 0).a + 0.03) discard;
  float y = q.y * 0.5 + 0.5, w = 0.95 * pow(sin(3.1416 * pow(clamp(y, 0.0, 1.0), 0.8)), 0.8) * (0.93 + 0.07 * sin(y * 70.0));
  float d = w - abs(q.x), a = smoothstep(0.0, fwidth(d) * 1.5, d); if (a < 0.02) discard;
  vec3 c = mix(vec3(0.42, 0.14, 0.02), vec3(0.5, 0.33, 0.04), vQ.z); c = mix(c, vec3(0.3, 0.045, 0.02), step(0.7, vQ.z) * 0.8);
  float vein = smoothstep(0.06, 0.0, abs(q.x)) + 0.5 * smoothstep(0.1, 0.0, abs(fract(y * 6.0 - abs(q.x) * 1.4) - 0.5));
  c *= 1.0 - 0.3 * vein; c *= 0.8 + 0.4 * n2(q * 6.0);
  o = vec4(c * (uSky * 0.8 + uSunCol * 0.5 * dapple(vP)), a * vQ.w);
}`;
const FOG = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uVol; uniform vec2 uPx; void main(){
  vec4 s = vec4(0); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) s += texture(uVol, v + vec2(x, y) * uPx * 1.3); s /= 9.0; o = vec4(s.rgb, 1.0 - s.a); }`;
const POST = HEAD + NOISE + `in vec2 v; out vec4 o; uniform sampler2D uS; uniform float uExp, uT, uClear, uNight; uniform vec2 uRes; uniform vec3 uVeil;
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main(){
  vec3 c = textureLod(uS, v, 0.0).rgb, b = vec3(0);
  for (int i = 0; i < 4; i++){ float l = 2.0 + float(i) * 1.2; vec2 e = exp2(l) / uRes * 0.7;
    b += (textureLod(uS, v + e * vec2(1, .4), l).rgb + textureLod(uS, v + e * vec2(-.4, 1), l).rgb + textureLod(uS, v + e * vec2(-1, -.4), l).rgb + textureLod(uS, v + e * vec2(.4, -1), l).rgb) * 0.0625; }
  c = mix(c, b, 0.13); c = mix(uVeil, c, uClear);
  c *= uExp; vec2 q = v - 0.5; c *= 1.0 - 0.75 * dot(q, q);
  float lum = dot(c, vec3(0.25, 0.65, 0.1)); c = mix(c, vec3(0.62, 0.83, 1.15) * lum, uNight * 0.55);
  c = pow(aces(c), vec3(1.0 / 2.2));
  c += (h12(gl_FragCoord.xy + fract(uT) * 91.0) - 0.5) * 0.018;
  o = vec4(c, 1);
}`;

const FOV = 45 * Math.PI / 180, EYE = [0, 2.35, 11.6], LOOK = [0, 2.45, 0];
const sub = (a, b) => a.map((x, i) => x - b[i]), norm = a => { const l = Math.hypot(...a); return a.map(x => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const SUN = norm([-0.60, 0.74, 0.16]);

export function camera(aspect) {
  const f = norm(sub(LOOK, EYE)), r = norm(cross(f, [0, 1, 0])), u = cross(r, f);
  let ty = Math.tan(FOV / 2); ty = Math.max(ty, Math.min(0.31 / aspect, 0.72));     // tall screens see more rather than less
  if (aspect > 2.1) ty *= 2.1 / aspect;
  const vp = M4.mul(M4.perspective(2 * Math.atan(ty), aspect, 0.1, 80), M4.lookAt(EYE, LOOK));
  return { eye: EYE, f, r, u, tan: [ty * aspect, ty], vp };
}
export const ray = (cam, x, y) => norm(cam.f.map((f, i) => f + cam.r[i] * (x * 2 - 1) * cam.tan[0] + cam.u[i] * (y * 2 - 1) * cam.tan[1]));

export function createRenderer(gl) {
  const P = {
    bake: compile(gl, VS, BAKE, ['a']), lit: compile(gl, VS, LIT, ['a']), frond: compile(gl, FROND_VS, FROND_FS), taa: compile(gl, VS, TAA, ['a']),
    part: compile(gl, VS, PART, ['a']), streak: compile(gl, STREAK_VS, STREAK_FS), wave: compile(gl, VS, WAVE, ['a']), hit: compile(gl, HIT_VS, HIT_FS),
    vol: compile(gl, VS, VOL, ['a']), comp: compile(gl, VS, COMP, ['a']), leaf: compile(gl, LEAF_VS, LEAF_FS), fog: compile(gl, VS, FOG, ['a']), post: compile(gl, VS, POST, ['a']),
  };
  // set uniforms by the shape of the value: textures are [unit, tex]
  const ints = new Set(['uMode', 'uMirror', 'uInit']);
  function use(prog, vals) {
    gl.useProgram(prog.p);
    for (const k in vals) {
      const loc = prog.U[k], x = vals[k]; if (!loc) continue;
      if (x.tex) { gl.activeTexture(gl.TEXTURE0 + x.unit); gl.bindTexture(gl.TEXTURE_2D, x.tex); gl.uniform1i(loc, x.unit); }
      else if (ints.has(k)) gl.uniform1i(loc, +x);
      else if (typeof x === 'number') gl.uniform1f(loc, x);
      else if (x.length === 2) gl.uniform2fv(loc, x); else if (x.length === 3) gl.uniform3fv(loc, x);
      else if (x.length === 4) gl.uniform4fv(loc, x); else gl.uniformMatrix4fv(loc, false, x);
    }
  }
  const T = (unit, tex) => ({ unit, tex });
  const camU = c => ({ uEye: c.eye, uR: c.r, uU: c.u, uF: c.f, uTan: c.tan });
  // several float textures written together
  function multi(w, h, kinds) {
    const M = { w, h, tex: [], fbo: gl.createFramebuffer() };
    M.tex = kinds.map(k => texture(gl, w, h, k === 32 ? { internal: gl.RGBA32F, type: gl.FLOAT, filter: gl.NEAREST } : { internal: gl.RGBA16F, type: gl.HALF_FLOAT }));
    gl.bindFramebuffer(gl.FRAMEBUFFER, M.fbo);
    M.tex.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    gl.drawBuffers(kinds.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    M.free = () => { M.tex.forEach(t => gl.deleteTexture(t)); gl.deleteFramebuffer(M.fbo); if (M.fboC) gl.deleteFramebuffer(M.fboC); };
    return M;
  }
  function read(M, i) {
    const out = new Float32Array(M.w * M.h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, M.fbo); gl.readBuffer(gl.COLOR_ATTACHMENT0 + i);
    gl.readPixels(0, 0, M.w, M.h, gl.RGBA, gl.FLOAT, out); gl.readBuffer(gl.COLOR_ATTACHMENT0);
    return out;
  }

  // ---- the bed from above, and a survey of the rock to plant on ----
  const BM = 256, bedM = multi(BM, BM, [32, 32, 32]);
  gl.viewport(0, 0, BM, BM); use(P.bake, { uMode: 2, uJit: [0, 0], uSun: SUN, ...camU(camera(2)) }); fullscreen(gl);
  const raw = read(bedM, 0), bed = new Float32Array(BM * BM); for (let i = 0; i < bed.length; i++) bed[i] = raw[i * 4];
  bedM.free();
  const bedRGBA = new Float32Array(BM * BM * 4); for (let i = 0; i < bed.length; i++) bedRGBA[i * 4] = bed[i];
  const bedTex = texture(gl, BM, BM, { internal: gl.RGBA16F, type: gl.FLOAT, data: bedRGBA });
  const sv = multi(480, 220, [32, 32, 32]);
  gl.bindFramebuffer(gl.FRAMEBUFFER, sv.fbo); gl.viewport(0, 0, sv.w, sv.h);
  use(P.bake, { uMode: 3, uJit: [0, 0], uSun: SUN, ...camU(camera(2.1)) }); fullscreen(gl);
  const survey = { w: sv.w, h: sv.h, pos: read(sv, 0), nor: read(sv, 1), ext: read(sv, 2) };
  sv.free(); gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  // ---- plants ----
  const frondVao = gl.createVertexArray(), frondBuf = gl.createBuffer(); let frondN = 0;
  gl.bindVertexArray(frondVao); gl.bindBuffer(gl.ARRAY_BUFFER, frondBuf);
  for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 48, i * 16); gl.vertexAttribDivisor(i, 1); }
  const leafVao = gl.createVertexArray(), leafBuf = gl.createBuffer(); let leafN = 0;
  gl.bindVertexArray(leafVao); gl.bindBuffer(gl.ARRAY_BUFFER, leafBuf);
  for (let i = 0; i < 2; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16); gl.vertexAttribDivisor(i, 1); }
  const emptyVao = gl.createVertexArray();
  gl.bindVertexArray(null);

  // ---- simulation state ----
  let parts = [multi(PW, PH, [32, 32]), multi(PW, PH, [32, 32])];
  let waves = [target(gl, WN, WN, { float: true }), target(gl, WN, WN, { float: true })];
  for (const w of waves) { gl.bindFramebuffer(gl.FRAMEBUFFER, w.fbo); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
  let curTex = null, inited = false, seed = 1, waveDebt = 0;

  function partStep(V, dt) {
    gl.disable(gl.BLEND); gl.bindFramebuffer(gl.FRAMEBUFFER, parts[1].fbo); gl.viewport(0, 0, PW, PH);
    seed = (seed + 0.6180339) % 97;
    use(P.part, { uP: T(0, parts[0].tex[0]), uV: T(1, parts[0].tex[1]), uDt: dt, uT: V.time, uFlow: V.flow, uSeed: seed, uInit: !inited, uHandP: V.handFall });
    inited = true; fullscreen(gl); parts.reverse();
  }
  function simulate(V, dt) {
    partStep(V, dt);
    // parcels that struck the pool push it down and leave foam
    gl.bindFramebuffer(gl.FRAMEBUFFER, waves[0].fbo); gl.viewport(0, 0, WN, WN);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    use(P.hit, { uP: T(0, parts[0].tex[0]), uV: T(1, parts[0].tex[1]) });
    gl.bindVertexArray(emptyVao); gl.drawArrays(gl.POINTS, 0, PW * PH); gl.bindVertexArray(null); gl.disable(gl.BLEND);
    waveDebt = Math.min(waveDebt + dt, 0.05); let tap = V.tap;
    while (waveDebt >= 1 / 120) {
      waveDebt -= 1 / 120;
      gl.bindFramebuffer(gl.FRAMEBUFFER, waves[1].fbo); gl.viewport(0, 0, WN, WN);
      use(P.wave, { uW: T(0, waves[0].tex), uBed: T(1, bedTex), uCur: T(2, curTex), uDt: 1 / 120, uT: V.time, uFlow: V.flow, uHand: V.hand, uTap: tap });
      tap = [0, 0, 1, 0]; fullscreen(gl); waves.reverse();
    }
    return tap[3] === 0;
  }

  // ---- screen targets and the progressive bake ----
  let S = null, jobs = [], cam = camera(1.6), frameN = 0, fresh = true;
  const SAMPLES = 10, MSAMPLES = 3, TX = 4, TY = 4;
  const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
  function resize(w, h, scale) {
    const sw = Math.max(2, Math.round(w * scale)), sh = Math.max(2, Math.round(h * scale));
    if (S && S.w === sw && S.h === sh) return;
    if (S) for (const k of S.all) k.free();
    const mw = sw >> 1, mh = sh >> 1; cam = camera(w / h);
    S = { w: sw, h: sh, mw, mh, bake: multi(sw, sh, [16, 16, 32]), mbake: multi(mw, mh, [16, 16, 32]),
      cur: target(gl, sw, sh, { float: true, depth: true }), hist: [target(gl, sw, sh, { float: true }), target(gl, sw, sh, { float: true })],
      mir: target(gl, mw, mh, { float: true, depth: true }), dens: target(gl, sw, sh, { float: true }),
      vol: [target(gl, mw, mh, { float: true }), target(gl, mw, mh, { float: true })], out: target(gl, sw, sh, { float: true, mips: true }) };
    S.all = [S.bake, S.mbake, S.cur, ...S.hist, S.mir, S.dens, ...S.vol, S.out];
    for (const M of [S.bake, S.mbake]) {
      // later samples refine the colours only; distances stay exact
      M.fboC = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, M.fboC);
      for (let i = 0; i < 2; i++) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, M.tex[i], 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    jobs = []; fresh = true;
    const tiles = []; for (let y = 0; y < TY; y++) for (let x = 0; x < TX; x++) tiles.push([x, y]);
    const add = (mir, s) => { for (const [x, y] of tiles) jobs.push({ mir, s, x, y }); };
    add(false, 0); add(true, 0); R.first = jobs.length;
    for (let s = 1; s < SAMPLES; s++) { add(false, s); if (s < MSAMPLES) add(true, s); }
    R.total = jobs.length;
  }
  function bakeSome(n) {
    if (!jobs.length) return;
    gl.enable(gl.SCISSOR_TEST);
    while (n-- > 0 && jobs.length) {
      const j = jobs.shift(), M = j.mir ? S.mbake : S.bake;
      gl.bindFramebuffer(gl.FRAMEBUFFER, j.s ? M.fboC : M.fbo); gl.viewport(0, 0, M.w, M.h);
      const x0 = Math.floor(M.w * j.x / TX), x1 = Math.floor(M.w * (j.x + 1) / TX), y0 = Math.floor(M.h * j.y / TY), y1 = Math.floor(M.h * (j.y + 1) / TY);
      gl.scissor(x0, y0, x1 - x0, y1 - y0);
      if (j.s) { gl.enable(gl.BLEND); gl.blendColor(0, 0, 0, 1 / (j.s + 1)); gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA); } else gl.disable(gl.BLEND);
      const jit = j.s ? [(halton(j.s, 2) - 0.5) * 1.2 / M.w, (halton(j.s, 3) - 0.5) * 1.2 / M.h] : [0, 0];
      use(P.bake, { uMode: j.mir ? 1 : 0, uJit: jit, uSun: SUN, ...camU(cam) }); fullscreen(gl);
    }
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
  }
  function fronds(V, mirror, jit) {
    use(P.frond, { uVP: cam.vp, uJit: jit, uMirror: mirror, uEye: cam.eye, uSun: SUN, uSunCol: V.sunCol, uSky: V.sky, uTime: V.time });
    gl.bindVertexArray(frondVao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 22, frondN); gl.bindVertexArray(null);
  }
  function streaks(V, mirror, w, h) {
    use(P.streak, { uP: T(0, parts[0].tex[0]), uV: T(1, parts[0].tex[1]), uOp: T(2, S.hist[0].tex), uVP: cam.vp, uEye: cam.eye, uRes: [w, h], uMirror: mirror, uSunCol: V.sunCol, uSky: V.sky });
    gl.bindVertexArray(emptyVao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, PW * PH); gl.bindVertexArray(null);
  }

  const R = {
    bed, BM, survey, first: 0, total: 0,
    get cam() { return cam; }, get pending() { return jobs.length; },
    // how far the first look at the gorge has come, 0..1
    get ready() { return Math.min(1, (R.total - jobs.length) / Math.max(1, R.first)); },
    setCurrent(vel, n) {
      const d = new Float32Array(n * n * 4); for (let i = 0; i < n * n; i++) { d[i * 4] = vel[i * 2]; d[i * 4 + 1] = vel[i * 2 + 1]; }
      curTex = texture(gl, n, n, { internal: gl.RGBA16F, type: gl.FLOAT, data: d });
    },
    setFronds(d) { gl.bindBuffer(gl.ARRAY_BUFFER, frondBuf); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW); frondN = d.length / 12; },
    setLeaves(d) { gl.bindBuffer(gl.ARRAY_BUFFER, leafBuf); gl.bufferData(gl.ARRAY_BUFFER, d, gl.DYNAMIC_DRAW); leafN = d.length / 8; },
    resize, simulate, bakeSome,
    // wait for the GPU: a texture only reports back once everything drawn to it is done
    finish(M = S.out) { gl.bindFramebuffer(gl.FRAMEBUFFER, M.fbo); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, new Float32Array(4)); },
    get targets() { return S; },
    draw(V, dest, outW, outH) {
      frameN++;
      const light = { uSun: SUN, uSunCol: V.sunCol, uSky: V.sky, uTime: V.time };
      const jit = [(halton(frameN % 16 + 1, 2) - 0.5) * 2 / S.w, (halton(frameN % 16 + 1, 3) - 0.5) * 2 / S.h];
      // still things and plants, smoothed over a few frames
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.ALWAYS);
      const solid = (mirror) => {
        const M = mirror ? S.mbake : S.bake, D = mirror ? S.mir : S.cur;
        gl.bindFramebuffer(gl.FRAMEBUFFER, D.fbo); gl.viewport(0, 0, D.w, D.h); gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.depthFunc(gl.ALWAYS); use(P.lit, { uB0: T(0, M.tex[0]), uB1: T(1, M.tex[1]), uB2: T(2, M.tex[2]), uMirror: mirror, ...camU(cam), ...light }); fullscreen(gl);
        gl.depthFunc(gl.LEQUAL); fronds(V, mirror, mirror ? [0, 0] : jit);
      };
      solid(false);
      solid(true);
      gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); streaks(V, true, S.mw, S.mh);
      gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
      const quick = fresh || jobs.length > R.total - R.first;
      gl.bindFramebuffer(gl.FRAMEBUFFER, S.hist[1].fbo); gl.viewport(0, 0, S.w, S.h);
      use(P.taa, { uCur: T(0, S.cur.tex), uHist: T(1, S.hist[0].tex), uK: quick ? 1 : 0.14 }); fullscreen(gl); S.hist.reverse();
      // falling water, as optical thickness
      gl.bindFramebuffer(gl.FRAMEBUFFER, S.dens.fbo); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); streaks(V, false, S.w, S.h); gl.disable(gl.BLEND);
      // mist at half size
      gl.bindFramebuffer(gl.FRAMEBUFFER, S.vol[1].fbo); gl.viewport(0, 0, S.mw, S.mh);
      use(P.vol, { uOp: T(0, S.hist[0].tex), uHist: T(1, S.vol[0].tex), uFlow: V.flow, uFrame: frameN % 64, uHaze: V.haze, uK: quick ? 1 : 0.1, ...camU(cam), ...light }); fullscreen(gl); S.vol.reverse();
      fresh = false;
      // the sun's direction on screen
      const o = [0, 3, 1], pr = p => { const m = cam.vp, w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]; return [0, 1].map(i => (m[i] * p[0] + m[4 + i] * p[1] + m[8 + i] * p[2] + m[12 + i]) / w * 0.5); };
      const a = pr(o), b = pr(o.map((x, i) => x + SUN[i])), sl = Math.hypot((b[0] - a[0]) * S.w / S.h, b[1] - a[1]), sd = [(b[0] - a[0]) / sl, (b[1] - a[1]) / sl];
      gl.bindFramebuffer(gl.FRAMEBUFFER, S.out.fbo); gl.viewport(0, 0, S.w, S.h);
      use(P.comp, { uOp: T(0, S.hist[0].tex), uMir: T(1, S.mir.tex), uDens: T(2, S.dens.tex), uW: T(3, waves[0].tex), uCur: T(4, curTex), uBed: T(5, bedTex), uFlow: V.flow, uRes: [S.w, S.h], uSunDir2: sd, ...camU(cam), ...light }); fullscreen(gl);
      gl.enable(gl.BLEND);
      if (leafN) {
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
        use(P.leaf, { uVP: cam.vp, uEye: cam.eye, uOp: T(0, S.hist[0].tex), ...light });
        gl.bindVertexArray(leafVao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, leafN); gl.bindVertexArray(null);
      }
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); use(P.fog, { uVol: T(0, S.vol[0].tex), uPx: [1 / S.mw, 1 / S.mh] }); fullscreen(gl);
      gl.disable(gl.BLEND);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, S.out.tex); gl.generateMipmap(gl.TEXTURE_2D);
      gl.bindFramebuffer(gl.FRAMEBUFFER, dest); gl.viewport(0, 0, outW, outH);
      use(P.post, { uS: T(0, S.out.tex), uExp: V.exposure, uT: V.time, uClear: V.clear, uNight: V.night, uRes: [S.w, S.h], uVeil: V.veil }); fullscreen(gl);
    },
  };
  R._read = read;
  return R;
}
