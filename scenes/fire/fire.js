// Cabin fire: a wood stove you can tend. The firebox is simulated in sim.js; this draws it into the
// photo of the cabin, runs the tongs and the wood basket, and makes the fire's sound.
import './sim.js';

const SH = {
vsQuad: `attribute vec2 a; varying vec2 vP;
uniform vec4 uBox;   // world rect → clip
void main(){ vP = mix(uBox.xy, uBox.zw, a * 0.5 + 0.5); gl_Position = vec4(a, 0.0, 1.0); }
`,
fsCommon: `precision highp float;
uniform float uTime, uThermal;
uniform vec2 uWH;
uniform sampler2D uLight, uWall, uGas;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float hash3(vec3 p){ p = fract(p*0.3183099 + 0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(hash3(i),hash3(i+vec3(1,0,0)),f.x), mix(hash3(i+vec3(0,1,0)),hash3(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash3(i+vec3(0,0,1)),hash3(i+vec3(1,0,1)),f.x), mix(hash3(i+vec3(0,1,1)),hash3(i+vec3(1,1,1)),f.x),f.y), f.z);
}
float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++){ s += a*noise(p); p = p*2.03 + vec3(1.7,9.2,3.1); a *= 0.5; } return s; }
// visible glow of a hot surface at T °C (Draper point ~525 °C), linear light
vec3 glow(float T){
  float t = clamp((T - 480.0) / 900.0, 0.0, 1.0);
  vec3 c = mix(vec3(0.55, 0.035, 0.0), vec3(1.0, 0.22, 0.015), smoothstep(0.0, 0.3, t));
  c = mix(c, vec3(1.0, 0.5, 0.1), smoothstep(0.25, 0.65, t));
  c = mix(c, vec3(1.0, 0.82, 0.5), smoothstep(0.6, 1.0, t));
  return c * pow(t, 1.6) * 6.0;
}
vec3 thermal(float T){   // false colour for the thermal view, 20–1200 °C
  float t = clamp((T - 20.0) / 1100.0, 0.0, 1.0);
  vec3 c = mix(vec3(0.02, 0.0, 0.12), vec3(0.45, 0.0, 0.6), smoothstep(0.0, 0.2, t));
  c = mix(c, vec3(0.95, 0.15, 0.1), smoothstep(0.15, 0.45, t));
  c = mix(c, vec3(1.0, 0.75, 0.1), smoothstep(0.4, 0.75, t));
  return mix(c, vec3(1.0, 1.0, 0.9), smoothstep(0.75, 1.0, t));
}
uniform float uRoom;   // room light reaching in through the open door, falling off toward the back
vec3 lightAt(vec2 w){ vec3 l = texture2D(uLight, w / uWH).rgb; return l * l + uRoom * vec3(0.05, 0.042, 0.034) * (0.6 + 0.4 * w.y / uWH.y); }
`,
fsWall: `varying vec2 vP;
uniform float uAsh;
void main(){
  vec2 w = vP;
  // firebrick, running bond, sooted toward the top and where smoke rolls
  float bh = 0.064, bw = 0.2;
  float row = floor(w.y / bh);
  float bx = w.x / bw + (mod(row, 2.0) * 0.5);
  vec2 cell = vec2(fract(bx), fract(w.y / bh));
  float mort = smoothstep(0.0, 0.025, cell.x) * smoothstep(1.0, 0.975, cell.x) * smoothstep(0.0, 0.06, cell.y) * smoothstep(1.0, 0.94, cell.y);
  float id = hash(vec2(floor(bx), row));
  vec3 brick = vec3(0.50, 0.38, 0.28) * (0.8 + 0.35 * id) * (0.85 + 0.3 * fbm(vec3(w * 60.0, 1.0)));
  vec3 mortar = vec3(0.42, 0.38, 0.33);
  vec3 alb = mix(mortar, brick, mort);
  float soot = clamp(0.55 + 0.4 * (w.y / uWH.y) + 0.25 * (fbm(vec3(w * 9.0, 3.0)) - 0.5), 0.0, 0.93);
  alb *= 1.0 - soot;
  // the side walls recede: darker toward the edges, the roof baffle above
  float edge = smoothstep(0.0, 0.05, w.x) * smoothstep(uWH.x, uWH.x - 0.05, w.x) * smoothstep(uWH.y, uWH.y - 0.05, w.y);
  vec3 L = lightAt(w);
  vec3 col = alb * L * (0.35 + 0.65 * edge);
  float Tw = texture2D(uWall, w / uWH).r * 1400.0;
  col += glow(Tw) * 0.35 * mort;
  // ash bed on the floor
  float ashTop = uAsh + 0.004 * (fbm(vec3(w.x * 40.0, 0.0, 2.0)) - 0.5);
  float ash = smoothstep(ashTop + 0.002, ashTop - 0.002, w.y);
  vec3 ashC = vec3(0.42, 0.40, 0.38) * (0.7 + 0.5 * fbm(vec3(w * 140.0, 5.0)));
  col = mix(col, ashC * L * 1.1, ash);
  if (uThermal > 0.5) col = thermal(Tw) * 0.25 + col * 0.15;
  gl_FragColor = vec4(col, 1.0);
}
`,
vsBody: `attribute vec2 aPos; attribute vec2 aUV; attribute vec4 aInfo; attribute vec2 aInfo2;
uniform vec4 uBox;
varying vec2 vUV; varying vec4 vInfo; varying vec2 vInfo2; varying vec2 vW;
void main(){
  vUV = aUV; vInfo = aInfo; vInfo2 = aInfo2; vW = aPos;
  gl_Position = vec4((aPos - uBox.xy) / (uBox.zw - uBox.xy) * 2.0 - 1.0, 0.0, 1.0);
}
`,
fsBody: `varying vec2 vUV; varying vec4 vInfo; varying vec2 vInfo2; varying vec2 vW;
uniform sampler2D uSeg;
uniform vec2 uSegSize;
// vInfo: row, nseg, r0 (m), halfLength (m); vInfo2: type, seed
vec4 seg(float row, float k){ return texture2D(uSeg, vec2((k + 0.5) / uSegSize.x, (row + 0.5) / uSegSize.y)); }
// cellular cracks (alligator char)
float cracks(vec2 p){
  vec2 i = floor(p), f = fract(p);
  float d1 = 9.0, d2 = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 o = vec2(hash(i + g), hash(i + g + 17.3)) * 0.8 + 0.1;
    float d = length(g + o - f);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return d2 - d1;
}
void main(){
  float row = vInfo.x, n = vInfo.y, r0 = vInfo.z, hl = vInfo.w, type = vInfo2.x, sd = vInfo2.y;
  float u = vUV.x, v = vUV.y;
  vec3 col; float alpha;
  if (type > 3.5) {   // iron grate bar or the paraffin firelighter
    float r = r0, d = length(vec2(max(abs(u) - hl, 0.0), v));
    alpha = smoothstep(r, r - 0.0012, d);
    if (alpha <= 0.0) discard;
    vec3 L = lightAt(vW);
    float z = sqrt(max(0.0, 1.0 - (v / r) * (v / r)));
    if (type < 4.5) {
      col = vec3(0.045, 0.04, 0.038) * L * (0.3 + 0.9 * z) + L * 0.06 * pow(z, 12.0);
      float Tb = texture2D(uWall, vec2(vW.x / uWH.x, 0.02)).r * 1400.0;
      col += glow(Tb) * 0.4;
      if (uThermal > 0.5) col = thermal(Tb) * 0.6;
    } else {
      float melt = fbm(vec3(vec2(u, v) * 400.0, sd));
      col = vec3(0.82, 0.78, 0.7) * L * (0.5 + 0.5 * z) * (0.8 + 0.3 * melt);
      col = mix(col, vec3(0.05, 0.03, 0.02), smoothstep(0.55, 0.75, melt) * 0.6);
    }
    gl_FragColor = vec4(col * alpha, alpha);
    return;
  }
  // which segment, blended with its neighbour
  float L2 = hl;
  float kf = clamp((u + L2) / (2.0 * L2) * n - 0.5, 0.0, n - 1.0);
  float k0 = floor(kf), k1 = min(k0 + 1.0, n - 1.0);
  vec4 S = mix(seg(row, k0), seg(row, k1), kf - k0);
  float T = S.r * 1400.0, charC = S.g, ashC = S.b, rr = max(S.a * r0, 0.0015);
  float coal = step(2.5, type);
  // outline: a log is a rounded-off cylinder seen side-on; a coal an irregular lump
  float ang = atan(v, u);
  float d;
  if (coal > 0.5) {
    // a broken chunk: a few flat facets and a rough edge
    float facet = 1.0;
    for (int i = 0; i < 5; i++) { float fa = sd * 37.0 + float(i) * 1.31 + hash(vec2(sd, float(i))) * 0.9; facet = min(facet, (0.78 + 0.15 * hash(vec2(float(i), sd))) / max(cos(ang - fa), 0.2)); }
    float rad = rr * min(facet, 1.05) * (0.92 + 0.14 * noise(vec3(cos(ang) * 5.0, sin(ang) * 5.0, sd * 9.0)));
    d = length(vec2(u, v)) - rad;
  } else {
    float wob = 1.0 + 0.05 * (noise(vec3(u * 60.0, sd * 7.0, 0.0)) - 0.5) * (1.0 + 2.0 * charC);
    vec2 q = vec2(abs(u) - (L2 - rr * 0.35), abs(v) - rr * wob + rr * 0.35);
    d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - rr * 0.35;
  }
  alpha = smoothstep(0.0009, -0.0009, d);
  if (alpha <= 0.0) discard;
  float z = coal > 0.5 ? sqrt(max(0.0, 1.0 - dot(vec2(u, v), vec2(u, v)) / (rr * rr))) : sqrt(max(0.0, 1.0 - (v / rr) * (v / rr)));
  vec3 L = lightAt(vW);
  vec2 g = vec2(u, v);
  // virgin wood: bark with furrows along the grain, or split faces with grain lines
  vec3 wood;
  if (type < 0.5) {
    float fur = fbm(vec3(u * 18.0, v * 260.0, sd * 13.0));
    wood = mix(vec3(0.10, 0.075, 0.055), vec3(0.24, 0.19, 0.14), smoothstep(0.35, 0.7, fur));
    wood *= 0.75 + 0.4 * fbm(vec3(u * 90.0, v * 90.0, sd));
  } else if (type < 1.5) {
    float grain = sin(v * 900.0 + 6.0 * fbm(vec3(u * 25.0, v * 40.0, sd)));
    wood = vec3(0.46, 0.34, 0.22) * (0.85 + 0.12 * grain) * (0.85 + 0.25 * fbm(vec3(u * 70.0, v * 160.0, sd + 2.0)));
  } else {
    float fur = fbm(vec3(u * 60.0, v * 500.0, sd * 13.0));
    wood = mix(vec3(0.16, 0.13, 0.11), vec3(0.32, 0.27, 0.22), fur);
  }
  // scorching before it chars
  float scorch = smoothstep(150.0, 320.0, T) * (1.0 - charC);
  wood *= 1.0 - 0.6 * scorch;
  // char: near-black, split into blocks across and along the grain
  float cs = coal > 0.5 ? 0.0028 : clamp(rr * 0.22, 0.003, 0.011);
  float cr = cracks(g / vec2(cs * 1.4, cs));
  float crack = smoothstep(0.06, 0.0, cr) * smoothstep(0.0, 0.25, charC);
  float patchy = smoothstep(charC - 0.25, charC + 0.05, fbm(vec3(g * 80.0, sd)));
  float isChar = coal > 0.5 ? 1.0 : 1.0 - patchy * (1.0 - step(0.98, charC));
  vec3 charCol = vec3(0.025, 0.022, 0.02) * (0.6 + 0.8 * fbm(vec3(g * 300.0, sd))) + vec3(0.02) * pow(1.0 - cr, 6.0);
  // ash: soft grey-white on the blocks, thickest where cooler
  float ashM = smoothstep(0.15, 0.7, ashC * (0.6 + 0.8 * fbm(vec3(g * 220.0, sd + 4.0)))) * (1.0 - crack);
  vec3 ashCol = vec3(0.55, 0.53, 0.5) * (0.8 + 0.3 * fbm(vec3(g * 500.0, 7.0)));
  vec3 alb = mix(wood, charCol, isChar);
  alb = mix(alb, ashCol, ashM * isChar);
  col = alb * L * (0.25 + 0.75 * z);
  // glow: cracks first, then the whole char surface; ash dims it
  float hotFace = smoothstep(600.0, 950.0, T);
  float em = isChar * mix(crack * 1.0 + 0.12, 0.75 + 0.5 * crack, hotFace) * (1.0 - 0.75 * ashM);
  if (coal > 0.5) em = (0.25 + 0.9 * smoothstep(0.3, 0.8, fbm(vec3(g * 160.0, sd + uTime * 0.06))) + crack * 0.25) * (1.0 - 0.8 * ashM) * (0.4 + 0.6 * z);
  col += glow(T * (0.94 + 0.08 * fbm(vec3(g * 150.0, uTime * 0.4 + sd)))) * em * (0.5 + 0.5 * z);
  if (uThermal > 0.5) col = thermal(T) * (0.55 + 0.45 * z);
  gl_FragColor = vec4(col * alpha, alpha);
}
`,
fsGas: `varying vec2 vP;
uniform vec2 uGasRes;
void main(){
  vec2 w = vP;
  float t = uTime;
  // fine turbulence the grid can't hold: rising, folding noise that distorts where we read the gas
  float n1 = fbm(vec3(w.x * 38.0, w.y * 22.0 - t * 2.6, t * 0.35));
  float n2 = fbm(vec3(w.x * 90.0, w.y * 55.0 - t * 5.0, t * 0.9 + 3.0));
  vec2 q = w + vec2((n1 - 0.5) * 0.012 + (n2 - 0.5) * 0.004, (n2 - 0.5) * 0.006);
  vec4 g = texture2D(uGas, q / uWH);
  float T = g.r * 1600.0, soot = g.g, smoke = g.b, react = g.a;
  vec3 col = vec3(0.0); float a = 0.0;
  if (uThermal > 0.5) {
    float s = smoothstep(60.0, 300.0, T);
    gl_FragColor = vec4(thermal(T) * s * 0.85, s * 0.85);
    return;
  }
  // luminous soot: its glow follows its temperature; ragged edges from the fine noise
  // luminous soot glows at its own temperature; the fine noise gives it ragged, folding edges
  float body = smoothstep(0.08, 0.6, soot * (0.4 + 1.2 * n2)) * smoothstep(620.0, 900.0, T);
  col += glow(T + 120.0 * (n2 - 0.5)) * body * 0.75;
  // hot gas without soot: a faint dull glow
  col += glow(T) * 0.06 * smoothstep(700.0, 1000.0, T);
  // blue where wood gas meets air and burns lean, before soot forms
  col += vec3(0.05, 0.1, 0.42) * smoothstep(0.55, 1.0, react) * (1.0 - smoothstep(0.15, 0.6, soot)) * 0.25 * (0.5 + n2);
  // smoke: thin, drifting, grey-brown, lit by the fire
  float sm = smoothstep(0.05, 0.9, smoke * (0.5 + 1.0 * n1));
  vec3 L = lightAt(w);
  a = sm * 0.3;
  col += vec3(0.55, 0.52, 0.5) * min(L, vec3(0.7)) * a;
  gl_FragColor = vec4(col, a);
}
`,
vsTongue: `attribute vec2 aPos; attribute vec2 aUV; attribute vec4 aInfo;
uniform vec4 uBox;
varying vec2 vUV; varying vec4 vInfo; varying vec2 vW;
void main(){ vUV = aUV; vInfo = aInfo; vW = aPos; gl_Position = vec4((aPos - uBox.xy) / (uBox.zw - uBox.xy) * 2.0 - 1.0, 0.0, 1.0); }
`,
fsTongue: `// flames standing on burning wood: one tongue per flaming segment, height from the Heskestad correlation
varying vec2 vUV; varying vec4 vInfo; varying vec2 vW;
void main(){
  if (uThermal > 0.5) discard;
  float vig = vInfo.x, sd = vInfo.y, H = vInfo.z, Wd = vInfo.w;
  float x = vUV.x, y = vUV.y;   // x in -1..1 across, y 0..1 up
  float t = uTime;
  // a buoyant diffusion flame: wide at the base, necking and breaking into flamelets as it rises
  float rise = t * (1.6 + 0.25 / max(H, 0.03));
  float sway = (fbm(vec3(sd * 7.0, y * 1.2 - t * 0.9, t * 0.3)) - 0.5) * 1.1 * y * y;
  float xx = x + sway;
  float n = fbm(vec3(xx * 1.6 + sd * 5.0, y * 2.6 - rise, t * 0.5 + sd));
  float n2 = fbm(vec3(xx * 4.0 + sd, y * 6.0 - rise * 1.6, t * 0.8));
  float width = 0.95 * pow(max(1.0 - y, 0.0), 0.75) * (0.55 + 0.45 * smoothstep(0.0, 0.25, y));
  float d = abs(xx) / max(width, 1e-3);
  float f = (1.0 - d) * (1.0 - y * 0.35) - (n - 0.35) * (0.35 + 1.1 * y) - (n2 - 0.5) * 0.25 * y;
  float I = smoothstep(0.0, 0.45, f) * smoothstep(0.0, 0.06, y) * vig;
  // hottest in the luminous core, cooler and redder at the edges and the ragged tip
  float Tf = 820.0 + 380.0 * smoothstep(0.0, 0.7, f) - 160.0 * y;
  vec3 col = glow(Tf) * I * 0.16;
  // the blue foot where gas leaves the wood and meets air
  col += vec3(0.04, 0.08, 0.38) * smoothstep(0.14, 0.0, y) * smoothstep(1.0, 0.3, abs(x)) * vig * 0.35;
  gl_FragColor = vec4(col, 0.0);
}
`,
vsSpark: `attribute vec2 aPos; attribute float aT;
uniform vec4 uBox; uniform float uPx;
varying float vT;
void main(){ vT = aT; gl_PointSize = uPx; gl_Position = vec4((aPos - uBox.xy) / (uBox.zw - uBox.xy) * 2.0 - 1.0, 0.0, 1.0); }
`,
fsSpark: `varying float vT;
void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(glow(vT) * a * 0.7, 0.0); }
`,
vsScreen: `attribute vec2 a; varying vec2 vS; void main(){ vS = a * 0.5 + 0.5; gl_Position = vec4(a, 0.0, 1.0); }
`,
fsScreen: `precision highp float;
varying vec2 vS;
uniform sampler2D uBg, uFire;
uniform vec2 uRes;
uniform vec4 uCam;     // visible photo rect in image px: x0, y0, x1, y1 (y down)
uniform vec4 uFB;      // firebox opening in image px
uniform float uGlow, uZoom, uDoor, uTime, uBlur;
const vec2 IMG = vec2(2400.0, 1350.0);
float hash(vec3 p){ p = fract(p*0.3183099 + 0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
vec3 lin(vec3 c){ return pow(c, vec3(2.2)); }
float box(vec2 px, vec4 r, float s){
  return smoothstep(r.x - s, r.x + s, px.x) * smoothstep(r.z + s, r.z - s, px.x) * smoothstep(r.y - s, r.y + s, px.y) * smoothstep(r.w + s, r.w - s, px.y);
}
void main(){
  vec2 px = vec2(mix(uCam.x, uCam.z, vS.x), mix(uCam.w, uCam.y, vS.y));
  vec2 uv = px / IMG;   // texture row 0 is the top of the photo
  vec3 col = lin(texture2D(uBg, clamp(uv, 0.0, 1.0)).rgb);
  // firelight spilling into the room, driven by what the simulated fire radiates through the front
  vec2 st = (px - vec2(1495.0, 470.0)) / 1350.0;
  vec2 fl = (px - vec2(1450.0, 1000.0)) / vec2(1500.0, 700.0);
  float near = exp(-dot(st, st) / 0.05) + 0.8 * exp(-dot(fl, fl) / 0.12);
  float lamp = smoothstep(120.0, 520.0, length(px - vec2(80.0, 110.0)));
  float room = (0.25 + 0.9 * near) * lamp;
  col *= 0.25 + 0.75 * (1.0 + (uGlow - 1.0) * room * 1.3);
  // the firebox interior is the simulation
  vec2 fuv = vec2((px.x - uFB.x) / (uFB.z - uFB.x), 1.0 - (px.y - uFB.y) / (uFB.w - uFB.y));
  float inside = box(px, uFB, 1.5);
  if (inside > 0.0) {
    vec3 fire = texture2D(uFire, fuv, uBlur).rgb;
    // the closed door's glass: a faint sheen and slight dimming
    fire = mix(fire, fire * 0.82 + vec3(0.006, 0.005, 0.004) * (0.6 + 0.4 * smoothstep(0.2, 0.8, fuv.x - fuv.y * 0.3)), uDoor);
    col = mix(col, fire, inside);
  }
  // when tending, the room falls away into the dark
  col *= mix(1.0, 0.55 + 0.45 * smoothstep(0.75, 0.0, length((vS - 0.5) * vec2(1.0, 1.2))), uZoom);
  col = col / (1.0 + col * 0.15);
  col = pow(col, vec3(1.0 / 2.2));
  col += (hash(vec3(gl_FragCoord.xy, fract(uTime) * 100.0)) - 0.5) / 255.0;
  gl_FragColor = vec4(min(col, 1.0), 1.0);
}
`,
};

const CSS = `
  body.tend #gl { cursor: none; }
  .scene-ui[data-scene=fire] .ui { color: #f0dcc0; }
  #tendBtn { left: 50%; bottom: 22px; transform: translateX(-50%); padding: 12px 22px; font-size: 15px; transition: opacity .5s; }
  #back { left: 16px; top: 16px; padding: 10px 16px; }
  #status { left: 50%; top: 16px; transform: translateX(-50%); text-align: center; pointer-events: none; }
  #status b { font-weight: 600; letter-spacing: .02em; }
  #status small { display: block; opacity: .7; font-size: 12px; margin-top: 2px; }
  #tools { top: 16px; right: 16px; display: flex; gap: 8px; }
  #tools .btn { padding: 10px 14px; }
  #tools .btn[aria-pressed="true"] { background: rgb(120 60 20 / .7); }
  #basket { left: 50%; bottom: 14px; transform: translateX(-50%); display: flex; gap: 6px; padding: 6px; border-radius: 18px;
            background: rgb(18 10 6 / .55); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); touch-action: none; }
  #basket button { width: 76px; height: 72px; border: 0; border-radius: 12px; background: rgb(255 240 220 / .06); color: #f0dcc0;
                   display: grid; grid-template-rows: 1fr auto; place-items: center; padding: 6px 2px 5px; cursor: grab; font: 12px system-ui, sans-serif; touch-action: none; }
  #basket button:hover { background: rgb(255 240 220 / .13); }
  #basket button:focus-visible { outline: 2px solid #f0d6b4; }
  #basket svg { width: 56px; height: 34px; overflow: visible; }
  #air { right: 16px; bottom: 84px; display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 10px 8px;
         border-radius: 16px; background: rgb(18 10 6 / .55); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); }
  #air input { writing-mode: vertical-lr; direction: rtl; height: 120px; width: 28px; accent-color: #d9844a; }
  #help { left: 16px; bottom: 100px; max-width: 250px; font-size: 13px; opacity: .85; pointer-events: none; transition: opacity 1s; }
  .tendonly { display: none !important; }
  body.tend .tendonly { display: flex !important; }
  body.tend #back.tendonly, body.tend #status.tendonly, body.tend #help.tendonly { display: block !important; }
  body.tend .roomonly { opacity: 0; pointer-events: none; }
  @media (max-width: 560px) {
    #basket button { width: 54px; height: 62px; font-size: 10px; } #basket svg { width: 42px; }
    #air { bottom: 92px; } #help { display: none !important; }
  }
`;

const HTML = `
<button id="tendBtn" class="ui btn roomonly">Tend the fire</button>
<button id="back" class="ui btn tendonly" aria-label="Close the stove and step back">← Room</button>
<div id="status" class="ui tendonly"><b id="st1">—</b><small id="st2"></small></div>
<div id="tools" class="ui tendonly">
  <button id="thermal" class="btn" aria-pressed="false" title="Thermal view (T)">Thermal</button>
</div>
<div id="help" class="ui tendonly">Grab wood with the tongs and drag it. Scroll or Q / E turns a held piece. Drag wood, a match or a firelighter in from the basket. Wood that touches keeps itself burning; spread it apart and it slowly goes out.</div>
<div id="air" class="ui tendonly"><span>Air</span><input id="airIn" type="range" min="0.15" max="1.6" step="0.01" value="0.8" aria-label="Air intake"></div>
<div id="basket" class="ui tendonly" aria-label="Wood basket">
  <button data-kind="twig" aria-label="Twigs"><svg viewBox="0 0 56 34"><g stroke="#8a6a4a" stroke-width="1.6" stroke-linecap="round"><path d="M4 22 52 14"/><path d="M6 27 50 20"/><path d="M8 17 46 25"/><path d="M10 12l38 6"/><path d="M30 15l8-6"/></g></svg>Twigs</button>
  <button data-kind="kindling" aria-label="Kindling"><svg viewBox="0 0 56 34"><g fill="#c8a477" stroke="#6b4a2a" stroke-width=".8"><path d="M4 20 52 13l1 4-48 7z"/><path d="M5 26 51 22l1 4-46 4z"/></g></svg>Kindling</button>
  <button data-kind="small" aria-label="Small log"><svg viewBox="0 0 56 34"><rect x="6" y="11" width="44" height="12" rx="5" fill="#5a4030" stroke="#2c1d12"/><ellipse cx="50" cy="17" rx="3" ry="6" fill="#c9a274"/></svg>Small</button>
  <button data-kind="medium" aria-label="Medium log"><svg viewBox="0 0 56 34"><rect x="4" y="8" width="46" height="18" rx="7" fill="#584031" stroke="#2c1d12"/><ellipse cx="50" cy="17" rx="4" ry="9" fill="#c9a274"/></svg>Medium</button>
  <button data-kind="large" aria-label="Large log"><svg viewBox="0 0 56 34"><path d="M3 6h45l4 11-4 12H3z" fill="#5f4532" stroke="#2c1d12"/><path d="M48 6l4 11-4 12-6-12z" fill="#d1ab7c"/></svg>Large</button>
  <button data-kind="match" aria-label="Match"><svg viewBox="0 0 56 34"><path d="M10 26 44 10" stroke="#d8c09a" stroke-width="2.4" stroke-linecap="round"/><ellipse cx="45" cy="9.5" rx="3.4" ry="2.6" fill="#b3261e" transform="rotate(-25 45 9.5)"/></svg>Match</button>
  <button data-kind="lighter" aria-label="Firelighter"><svg viewBox="0 0 56 34"><rect x="19" y="10" width="18" height="16" rx="2" fill="#efe9dc" stroke="#9a8f7c"/></svg>Firelighter</button>
</div>
`;

export function createFireScene(shell) {
shell.addStyle(CSS);
shell.root.insertAdjacentHTML('beforeend', `<div class="scene-ui" data-scene="fire">${HTML}</div>`);
const S = globalThis.FireSim;
const sim = S.create();
S.seed(sim, 'burning');
const W = S.W, H = S.H;

const { canvas, gl, ctx, msg } = shell;
// half floats let the firebox hold firelight's huge range; 8-bit linear light bands into blotches in the shadows
const hdr = shell.hdr;
let active = false;

// ---------------- GL helpers ----------------
const common = SH.fsCommon;
function shader(type, src) {
  const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o);
  if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(o), src.slice(0, 200));
  return o;
}
function program(vsId, fsId, withCommon = true, attribs = ['a']) {
  const p = gl.createProgram();
  gl.attachShader(p, shader(gl.VERTEX_SHADER, SH[vsId]));
  gl.attachShader(p, shader(gl.FRAGMENT_SHADER, (withCommon ? common : '') + SH[fsId]));
  attribs.forEach((n, i) => gl.bindAttribLocation(p, i, n));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) console.error(gl.getProgramInfoLog(p));
  const U = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const u = gl.getActiveUniform(p, i); U[u.name.replace('[0]', '')] = gl.getUniformLocation(p, u.name); }
  return { p, U };
}
function tex(w, h, filter = gl.LINEAR, data = null) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter === gl.LINEAR_MIPMAP_LINEAR ? gl.LINEAR : filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
const Pwall = program('vsQuad', 'fsWall');
const Pgas = program('vsQuad', 'fsGas');
const Pbody = program('vsBody', 'fsBody', true, ['aPos', 'aUV', 'aInfo', 'aInfo2']);
const Ptongue = program('vsTongue', 'fsTongue', true, ['aPos', 'aUV', 'aInfo']);
const Pspark = program('vsSpark', 'fsSpark', true, ['aPos', 'aT']);
const Pscreen = program('vsScreen', 'fsScreen', false);

const quad = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, quad);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
const dyn = gl.createBuffer();

// simulation data textures
const SEGW = 16, SEGH = 256;
const segData = new Uint8Array(SEGW * SEGH * 4), segTex = tex(SEGW, SEGH, gl.NEAREST);
const NX = S.NX, NY = S.NY;
const gasData = new Uint8Array(NX * NY * 4), gasTex = tex(NX, NY);
const LX = 28, LY = 30;
const lightF = new Float32Array(LX * LY * 3), lightTmp = new Float32Array(LX * LY * 3), lightData = new Uint8Array(LX * LY * 4), lightTex = tex(LX, LY);
const wallData = new Uint8Array(8 * 8 * 4), wallTex = tex(8, 8);

// the firebox is drawn into its own texture, then placed into the room
let FBS = 1024, fbTex, fbo;
function makeFB(size) {
  FBS = size;
  if (fbTex) { gl.deleteTexture(fbTex); gl.deleteFramebuffer(fbo); }
  fbTex = tex(size, size, gl.LINEAR_MIPMAP_LINEAR);
  if (hdr) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, size, size, 0, gl.RGBA, gl.HALF_FLOAT, null);
  fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fbTex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}

// ---------------- photo and camera ----------------
const IMG = { w: 2400, h: 1350 };
const FBpx = [1328, 312, 1662, 668];     // firebox opening in the photo
let bgTex = null;
const img = new Image();
img.onload = () => {
  bgTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, bgTex);
  try {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
  } catch (e) { msg.textContent = 'The photo could not be loaded here. Open this page through a web server.'; bgTex = null; return; }
  for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]])
    gl.texParameteri(gl.TEXTURE_2D, p, v);
};
img.onerror = () => { msg.textContent = 'cabin.jpg is missing.'; };
img.src = new URL('./cabin.jpg', import.meta.url).href;

let cw = 1, ch = 1, dpr = 1;
function resize(w, h, d) {
  cw = w; ch = h; dpr = d;
  const want = Math.max(cw, ch) > 1500 ? 2048 : 1024;
  if (want !== FBS || !fbTex) makeFB(want);
}

let zoom = 0, zoomTarget = 0;
const ease = t => t * t * (3 - 2 * t);
function camRect(z) {
  // room view: the photo covers the screen, the stove kept in frame on narrow screens
  const ar = cw / ch, iar = IMG.w / IMG.h;
  let room;
  if (ar > iar) { const h = IMG.w / ar; room = [0, (IMG.h - h) / 2, IMG.w, (IMG.h + h) / 2]; }
  else { const w = IMG.h * ar, cx = Math.min(Math.max(IMG.w * 0.62, w / 2), IMG.w - w / 2); room = [cx - w / 2, 0, cx + w / 2, IMG.h]; }
  // tending view: the firebox opening fills the screen, room for the basket below
  const fw = FBpx[2] - FBpx[0], fh = FBpx[3] - FBpx[1];
  const padTop = 0.07, padBot = 0.2;
  let hView = fh / (1 - padTop - padBot), wView = hView * ar;
  if (wView < fw * 1.06) { wView = fw * 1.06; hView = wView / ar; }
  const cx = (FBpx[0] + FBpx[2]) / 2, top = FBpx[1] - hView * padTop * (hView * (1 - padTop - padBot) >= fh ? 1 : 0.5);
  const tend = [cx - wView / 2, top, cx + wView / 2, top + hView];
  const e = ease(z);
  return room.map((v, i) => v + (tend[i] - v) * e);
}
// screen px ↔ firebox world metres
let cam = camRect(0);
function toWorld(sx, sy) {
  const px = cam[0] + (sx * dpr / cw) * (cam[2] - cam[0]), py = cam[1] + (sy * dpr / ch) * (cam[3] - cam[1]);
  return [(px - FBpx[0]) / (FBpx[2] - FBpx[0]) * W, (1 - (py - FBpx[1]) / (FBpx[3] - FBpx[1])) * H];
}
function toScreen(x, y) {   // device px
  const px = FBpx[0] + x / W * (FBpx[2] - FBpx[0]), py = FBpx[1] + (1 - y / H) * (FBpx[3] - FBpx[1]);
  return [(px - cam[0]) / (cam[2] - cam[0]) * cw, (py - cam[1]) / (cam[3] - cam[1]) * ch];
}

// ---------------- per-frame data for the GPU ----------------
const MAXV = 6 * 600;
const vbuf = new Float32Array(MAXV * 10);
const tbuf = new Float32Array(6 * 400 * 8);
const rowOf = new Map();
function uploadSim() {
  // segments → texture rows
  let row = 0;
  rowOf.clear();
  for (const b of sim.bodies) {
    if (!b.segs.length || row >= SEGH) continue;
    rowOf.set(b, row);
    for (let k = 0; k < Math.min(b.segs.length, SEGW); k++) {
      const s = b.segs[k], o = (row * SEGW + k) * 4;
      const A = Math.max(s.A, 1e-6);
      const charC = b.kind === 'coal' ? 1 : Math.min(1, s.ch / (A * 160) / 0.0012);   // char layer ~1.2 mm covers the bark
      const ashC = Math.min(1, s.ash / (A * 500) / 0.0008);
      segData[o] = Math.min(255, Math.max(0, s.Ts / 1400 * 255));
      segData[o + 1] = charC * 255;
      segData[o + 2] = ashC * 255;
      segData[o + 3] = Math.min(1, s.r / Math.max(b.r0 || s.r0, 1e-4)) * 255;
    }
    row++;
  }
  gl.bindTexture(gl.TEXTURE_2D, segTex);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SEGW, SEGH, gl.RGBA, gl.UNSIGNED_BYTE, segData);
  // gas
  const F = sim.F;
  for (let k = 0; k < NX * NY; k++) {
    const o = k * 4, T = F.T[k];
    gasData[o] = Math.min(255, Math.max(0, T / 1600 * 255));
    gasData[o + 1] = Math.min(255, F.s[k] / 0.003 * 255);
    // smoke: tar condensing out of wood gas that cooled before it could burn, and soot that cooled
    const cool = Math.max(0, Math.min(1, (520 - T) / 250));
    const sm = Math.max(0, F.f[k] - 0.06) * 3 * cool + F.s[k] / 0.004 * Math.max(0, Math.min(1, (650 - T) / 300));
    gasData[o + 2] = Math.min(255, sm * 255);
    gasData[o + 3] = Math.min(255, Math.sqrt(F.react[k] / 25) * 255);
  }
  gl.bindTexture(gl.TEXTURE_2D, gasTex);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, NX, NY, gl.RGBA, gl.UNSIGNED_BYTE, gasData);
  // walls
  const back = sim.walls.back;
  for (let i = 0; i < 64; i++) { wallData[i * 4] = Math.min(255, back[i].T / 1400 * 255); wallData[i * 4 + 3] = 255; }
  gl.bindTexture(gl.TEXTURE_2D, wallTex);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 8, 8, gl.RGBA, gl.UNSIGNED_BYTE, wallData);
  buildLight();
}

// firelight inside the box: everything that glows lights everything else
function splat(x, y, P, r, g, b) {
  const fx = x / W * LX - 0.5, fy = y / H * LY - 0.5;
  const i0 = Math.floor(fx), j0 = Math.floor(fy);
  for (let j = j0 - 3; j <= j0 + 4; j++) for (let i = i0 - 3; i <= i0 + 4; i++) {
    if (i < 0 || j < 0 || i >= LX || j >= LY) continue;
    const dx = (i - fx) * W / LX, dy = (j - fy) * H / LY;
    const w = P / (dx * dx + dy * dy + 0.004);
    const o = (i + j * LX) * 3;
    lightF[o] += w * r; lightF[o + 1] += w * g; lightF[o + 2] += w * b;
  }
}
function buildLight() {
  lightF.fill(0);
  const F = sim.F;
  // flames: the gas grid's radiant output and the tongues on the wood
  for (let j = 0; j < NY; j += 3) for (let i = 0; i < NX; i += 3) {
    let P = 0;
    for (let b = 0; b < 3; b++) for (let a = 0; a < 3; a++) { const k = i + a + (j + b) * NX; if (k < NX * NY) P += F.emit[k] + F.react[k] * 0.06; }
    if (P > 0.5) splat((i + 1.5) * S.DX, (j + 1.5) * S.DX, P, 1.0, 0.55, 0.22);
  }
  for (const b of sim.bodies) for (const s of b.segs) {
    if (s.flame) splat(s.wx, s.wy + (s.flameL || 0.05) * 0.4, s.vol * 14e6 * 0.3, 1.0, 0.6, 0.25);
    if (s.Ts > 500) { const P = 5.67e-8 * ((s.Ts + 273) ** 4) * s.A * 0.15 * Math.min(1, (s.Ts - 500) / 300); splat(s.wx, s.wy, P, 1.0, 0.35, 0.1); }
  }
  for (const b of sim.bodies) if (b.kind === 'lighter' && b.life > 0) splat(b.x, b.y + 0.04, 250, 1.0, 0.6, 0.3);
  if (sim.match) splat(sim.match.x, sim.match.y + 0.015, 40, 1.0, 0.6, 0.3);
  // soften (light bounces off the brick) and tone-map into 8 bits
  for (let pass = 0; pass < 2; pass++) {
    lightTmp.set(lightF);
    for (let j = 0; j < LY; j++) for (let i = 0; i < LX; i++) for (let c = 0; c < 3; c++) {
      let s = 0, n = 0;
      for (let d = -1; d <= 1; d++) { const ii = i + d; if (ii >= 0 && ii < LX) { s += lightTmp[(ii + j * LX) * 3 + c]; n++; } }
      for (let d = -1; d <= 1; d += 2) { const jj = j + d; if (jj >= 0 && jj < LY) { s += lightTmp[(i + jj * LX) * 3 + c]; n++; } }
      lightF[(i + j * LX) * 3 + c] = s / n;
    }
  }
  let tot = 0; for (let k = 0; k < lightF.length; k += 3) tot += lightF[k];
  const amb = 0.012 + tot / lightF.length * 3e-6;   // brick-bounced ambient
  for (let k = 0; k < LX * LY; k++) {
    // compress brightness but keep the hue: firelight stays orange however strong it is
    const r = lightF[k * 3] * 2.2e-5 + amb, g = lightF[k * 3 + 1] * 2.2e-5 + amb * 0.6, b = lightF[k * 3 + 2] * 2.2e-5 + amb * 0.35;
    const m = Math.max(r, 1e-6), sc = 1.3 / (1 + m);
    // stored as sqrt so dim light keeps its precision
    lightData[k * 4] = Math.min(255, 255 * Math.sqrt(r * sc)); lightData[k * 4 + 1] = Math.min(255, 255 * Math.sqrt(g * sc)); lightData[k * 4 + 2] = Math.min(255, 255 * Math.sqrt(b * sc));
  }
  gl.bindTexture(gl.TEXTURE_2D, lightTex);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, LX, LY, gl.RGBA, gl.UNSIGNED_BYTE, lightData);
}

const typeCode = b => b.kind === 'coal' ? 3 : b.kind === 'lighter' ? 5 : b.type === 'twig' ? 2 : (b.split && b.type === 'kindling') ? 1 : b.type === 'large' ? (b.seed > 0.5 ? 1 : 0) : 0;
function pushQuad(buf, n, cx, cy, a, hu, hv, fill) {
  const c = Math.cos(a), s = Math.sin(a);
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
  for (const [p, q] of corners) {
    const u = p * hu, v = q * hv;
    fill(buf, n++, cx + c * u - s * v, cy + s * u + c * v, u, v);
  }
  return n;
}
function buildBodies() {
  let n = 0;
  const put = (info) => (buf, i, x, y, u, v) => { const o = i * 10; buf[o] = x; buf[o + 1] = y; buf[o + 2] = u; buf[o + 3] = v; buf.set(info, o + 4); };
  // grate bars first: the coals and logs rest in front of them
  for (const gx of S.GRATE_X) n = pushQuad(vbuf, n, gx, S.GRATE_Y, 0, S.GRATE_R + 0.002, S.GRATE_R + 0.002, put([0, 0, S.GRATE_R, 0, 4, 0]));
  // coals, then wood, then whatever the tongs hold on top
  const order = sim.bodies.slice().sort((p, q) => (p.kind === 'coal' ? 0 : 1) - (q.kind === 'coal' ? 0 : 1) || (p === sim.tongs.held) - (q === sim.tongs.held));
  for (const b of order) {
    if (n + 6 > MAXV) break;
    if (b.kind === 'lighter') { n = pushQuad(vbuf, n, b.x, b.y, b.a, b.hl + b.r + 0.002, b.r + 0.002, put([0, 0, b.r, b.hl, 5, b.seed])); continue; }
    const row = rowOf.get(b); if (row === undefined) continue;
    const r0 = Math.max(...b.segs.map(s => s.r0));
    b.r0 = r0;
    if (b.kind === 'coal') { const r = b.segs[0].r; n = pushQuad(vbuf, n, b.x, b.y, b.a, r * 1.25 + 0.002, r * 1.25 + 0.002, put([row, 1, r, r, 3, b.seed])); continue; }
    n = pushQuad(vbuf, n, b.x, b.y, b.a, b.L / 2 + 0.002, r0 * 1.1 + 0.002, put([row, Math.min(b.segs.length, SEGW), r0, b.L / 2, typeCode(b), b.seed]));
  }
  return n;
}
function buildTongues() {
  let n = 0;
  const put = (info) => (buf, i, x, y, u, v) => { const o = i * 8; buf[o] = x; buf[o + 1] = y; buf[o + 2] = u; buf[o + 3] = v; buf.set(info, o + 4); };
  const add = (x, y, w, h, vig, seed) => {
    if (n + 6 > 2400) return;
    const fill = put([vig, seed, h, w]);
    for (const [p, q] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) fill(tbuf, n++, x + p * w, y + q * h, p, q);
  };
  for (const b of sim.bodies) for (let k = 0; k < b.segs.length; k++) {
    const s = b.segs[k];
    if (!s.flame || b.kind === 'coal') continue;
    const L = Math.min(0.25, (s.flameL || 0.04) * 0.8 + 0.015);
    add(s.wx, s.wy + s.r * 0.3, Math.max(b.dl * 1.1, 0.012) + L * 0.18, L * 1.1, Math.min(1, s.vig + 0.3), b.seed * 7 + k * 0.37);
  }
  for (const b of sim.bodies) if (b.kind === 'lighter' && b.life > 0) add(b.x, b.y + b.r * 0.5, 0.016, 0.09 * Math.min(1, b.life / 30), 1, b.seed);
  if (sim.match) add(sim.match.x, sim.match.y, 0.006, 0.03, 1, 3.3);
  return n;
}

// ---------------- render ----------------
const box = [0, 0, W, H];
function drawFirebox(time, thermal) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.viewport(0, 0, FBS, FBS);
  const bind = (P) => {
    gl.useProgram(P.p);
    const U = P.U;
    if (U.uBox) gl.uniform4fv(U.uBox, box);
    if (U.uWH) gl.uniform2f(U.uWH, W, H);
    if (U.uTime) gl.uniform1f(U.uTime, time);
    if (U.uThermal) gl.uniform1f(U.uThermal, thermal);
    if (U.uRoom) gl.uniform1f(U.uRoom, ease(zoom));
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, lightTex); if (U.uLight) gl.uniform1i(U.uLight, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, wallTex); if (U.uWall) gl.uniform1i(U.uWall, 2);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, gasTex); if (U.uGas) gl.uniform1i(U.uGas, 3);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, segTex); if (U.uSeg) gl.uniform1i(U.uSeg, 4);
    return U;
  };
  const fullQuad = () => {
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    for (let i = 1; i < 4; i++) gl.disableVertexAttribArray(i);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
  // back wall and ash bed
  gl.disable(gl.BLEND);
  let U = bind(Pwall);
  gl.uniform1f(U.uAsh, sim.ashLevel);
  fullQuad();
  // wood, coals, grate
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const nb = buildBodies();
  U = bind(Pbody);
  gl.uniform2f(U.uSegSize, SEGW, SEGH);
  gl.bindBuffer(gl.ARRAY_BUFFER, dyn);
  gl.bufferData(gl.ARRAY_BUFFER, vbuf.subarray(0, nb * 10), gl.DYNAMIC_DRAW);
  for (let i = 0; i < 4; i++) gl.enableVertexAttribArray(i);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 40, 0);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 40, 8);
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 40, 16);
  gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 40, 32);
  gl.drawArrays(gl.TRIANGLES, 0, nb);
  // gas: smoke over, flame glow added
  U = bind(Pgas);
  gl.uniform2f(U.uGasRes, NX, NY);
  fullQuad();
  // flame tongues on the wood, sparks
  gl.blendFunc(gl.ONE, gl.ONE);
  const nt = buildTongues();
  if (nt) {
    U = bind(Ptongue);
    gl.bindBuffer(gl.ARRAY_BUFFER, dyn);
    gl.bufferData(gl.ARRAY_BUFFER, tbuf.subarray(0, nt * 8), gl.DYNAMIC_DRAW);
    for (let i = 0; i < 3; i++) gl.enableVertexAttribArray(i);
    gl.disableVertexAttribArray(3);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 32, 0);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 32, 8);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16);
    gl.drawArrays(gl.TRIANGLES, 0, nt);
  }
  if (sim.sparks.length && !thermal) {
    const sp = new Float32Array(sim.sparks.length * 3);
    sim.sparks.forEach((p, i) => { sp[i * 3] = p.x; sp[i * 3 + 1] = p.y; sp[i * 3 + 2] = p.T; });
    U = bind(Pspark);
    gl.uniform1f(U.uPx, Math.max(2, FBS / 400));
    gl.bindBuffer(gl.ARRAY_BUFFER, dyn);
    gl.bufferData(gl.ARRAY_BUFFER, sp, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1);
    for (let i = 2; i < 4; i++) gl.disableVertexAttribArray(i);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 12, 0);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 12, 8);
    gl.drawArrays(gl.POINTS, 0, sim.sparks.length);
  }
  gl.disable(gl.BLEND);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, fbTex);
  gl.generateMipmap(gl.TEXTURE_2D);
}

function drawScreen(time, target) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  gl.viewport(0, 0, cw, ch);
  gl.useProgram(Pscreen.p);
  const U = Pscreen.U;
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, bgTex); gl.uniform1i(U.uBg, 0);
  gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, fbTex); gl.uniform1i(U.uFire, 5);
  gl.uniform2f(U.uRes, cw, ch);
  gl.uniform4fv(U.uCam, cam);
  gl.uniform4fv(U.uFB, FBpx);
  gl.uniform1f(U.uGlow, glow);
  gl.uniform1f(U.uZoom, ease(zoom));
  gl.uniform1f(U.uDoor, 1 - ease(zoom));
  gl.uniform1f(U.uTime, time);
  // the photo is shot with the stove out of focus; match its depth of field until we lean in
  const fbOnScreen = (FBpx[3] - FBpx[1]) / (cam[3] - cam[1]) * ch;
  gl.uniform1f(U.uBlur, Math.max(0, Math.log2(FBS / fbOnScreen) + 1.6 * (1 - ease(zoom))));
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  for (let i = 1; i < 4; i++) gl.disableVertexAttribArray(i);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

// ---------------- the tongs, the match, the piece being brought in: drawn over everything ----------------
function drawOverlay() {
  if (zoom < 0.5) return;
  const T = sim.tongs, light = Math.min(1.4, 0.35 + glow * 0.5);
  const [tx, ty] = toScreen(T.x, T.y);
  const scale = ch / 900;
  // match
  if (sim.match && sim.match.held) {
    const [mx, my] = toScreen(sim.match.x, sim.match.y);
    ctx.save();
    ctx.translate(mx, my); ctx.rotate(0.5);
    ctx.fillStyle = '#d8c09a'; ctx.fillRect(-3 * scale, 2 * scale, 6 * scale, 110 * scale);
    ctx.fillStyle = sim.match.life < 12 ? '#2a1a12' : '#7a1d16';
    ctx.beginPath(); ctx.ellipse(0, 0, 5 * scale, 7 * scale, 0, 0, 6.3); ctx.fill();
    ctx.restore();
  }
  if (!T.active) return;
  // two iron arms from a hinge off the bottom right, meeting at the jaws
  const hx = cw * 0.92, hy = ch * 1.08;
  const dx = tx - hx, dy = ty - hy, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
  const open = T.held ? 0.15 : T.down ? 0.45 : 1;
  const gap = (6 + 16 * open) * scale;
  const iron = `rgb(${18 + 40 * light | 0},${14 + 22 * light | 0},${12 + 12 * light | 0})`;
  const rim = `rgba(255,${150 + 40 * light | 0},80,${0.15 + 0.35 * Math.min(1, light)})`;
  for (const side of [-1, 1]) {
    const jx = tx + nx * gap * side, jy = ty + ny * gap * side;
    const bx = tx - ux * 90 * scale + nx * (gap + 7 * scale) * side, by = ty - uy * 90 * scale + ny * (gap + 7 * scale) * side;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = iron; ctx.lineWidth = 9 * scale;
    ctx.beginPath(); ctx.moveTo(hx + nx * 14 * scale * side, hy + ny * 14 * scale * side); ctx.lineTo(bx, by); ctx.lineTo(jx, jy); ctx.stroke();
    ctx.strokeStyle = rim; ctx.lineWidth = 2 * scale;
    ctx.beginPath(); ctx.moveTo(bx + nx * 3 * scale * side, by + ny * 3 * scale * side); ctx.lineTo(jx + nx * 3 * scale * side, jy + ny * 3 * scale * side); ctx.stroke();
    // claw
    ctx.fillStyle = iron;
    ctx.beginPath(); ctx.arc(jx, jy, 6 * scale, 0, 6.3); ctx.fill();
  }
}

// ---------------- interaction ----------------
const body = document.body;
let tending = false;
function setTending(on) {
  tending = on;
  zoomTarget = on ? 1 : 0;
  body.classList.toggle('tend', on);
  sim.doorOpen = on;
  if (!on) { sim.release(); sim.tongs.active = false; sim.tongs.down = false; }
  shell.audio.start();
  shell.setChrome(!on);
}
document.getElementById('tendBtn').addEventListener('click', e => { e.stopPropagation(); setTending(true); });
document.getElementById('back').addEventListener('click', () => setTending(false));
addEventListener('keydown', e => {
  if (!active || e.target.closest?.('input')) return;
  if (e.key === 'Escape' && tending) setTending(false);
  if (!tending) { if (e.key === 'Enter' || e.key === ' ') setTending(true); return; }
  if (e.key === 'q' || e.key === 'Q') sim.rotateHeld(0.12);
  if (e.key === 'e' || e.key === 'E') sim.rotateHeld(-0.12);
  if (e.key === 't' || e.key === 'T') toggleThermal();
});
let thermalOn = false;
function toggleThermal() { thermalOn = !thermalOn; document.getElementById('thermal').setAttribute('aria-pressed', thermalOn); }
document.getElementById('thermal').addEventListener('click', toggleThermal);
document.getElementById('airIn').addEventListener('input', e => { sim.air = +e.target.value; });

const inBox = (x, y) => x > -0.02 && x < W + 0.02 && y > -0.02 && y < H + 0.04;
const clampBox = (x, y) => [Math.max(0.008, Math.min(W - 0.008, x)), Math.max(0.006, Math.min(H - 0.008, y))];
const pointers = new Map();
let twist = null, lastMove = performance.now();
let carrying = null;   // something brought in from the basket

let roomDown = null;
canvas.addEventListener('pointerdown', e => {
  if (!active) return;
  shell.audio.start();
  if (!tending) { roomDown = [e.clientX, e.clientY]; return; }
  try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (pointers.size === 2 && sim.tongs.held) {
    const [a, b] = [...pointers.values()];
    twist = { ang: Math.atan2(b[1] - a[1], b[0] - a[0]), start: sim.tongs.ang };
    return;
  }
  const [x, y] = toWorld(e.clientX, e.clientY);
  const T = sim.tongs;
  T.active = true; T.down = true;
  [T.x, T.y] = clampBox(x, y);
  T.vx = T.vy = 0;
  const b = sim.pick(x, y);
  if (b && b.kind !== 'lighter') { sim.grab(b, T.x, T.y); sound.clank(0.5); }
  else T.tip = true;
});
canvas.addEventListener('pointermove', e => {
  if (!active) return;
  if (!tending) return;
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (twist && pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    sim.tongs.ang = twist.start - (ang - twist.ang);
    return;
  }
  const [x, y] = clampBox(...toWorld(e.clientX, e.clientY));
  const T = sim.tongs, now = performance.now(), dt = Math.max(1, now - lastMove) / 1000;
  lastMove = now;
  T.active = true;
  if (T.down) { T.vx = T.vx * 0.5 + 0.5 * (x - T.x) / dt; T.vy = T.vy * 0.5 + 0.5 * (y - T.y) / dt; }
  T.x = x; T.y = y;
});
function endPointer(e) {
  if (!active) return;
  if (!tending && roomDown) {
    // in the room: tapping the stove opens it (a drag is a swipe to another scene)
    const moved = Math.hypot(e.clientX - roomDown[0], e.clientY - roomDown[1]);
    const [x, y] = toWorld(e.clientX, e.clientY);
    roomDown = null;
    if (e.type === 'pointerup' && moved < 12 && (inBox(x, y) || zoom > 0.2)) setTending(true);
    return;
  }
  pointers.delete(e.pointerId);
  if (twist) { if (pointers.size < 2) twist = null; return; }
  if (!tending) return;
  const T = sim.tongs;
  T.down = false; T.tip = false; T.vx = T.vy = 0;
  if (T.held) { sim.release(); sound.clank(0.25); }
  if (e.pointerType !== 'mouse') T.active = false;
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('pointerleave', e => { if (!active) return; if (e.pointerType === 'mouse' && !sim.tongs.down) sim.tongs.active = false; });
canvas.addEventListener('wheel', e => { if (active && tending) { e.preventDefault(); sim.rotateHeld(-Math.sign(e.deltaY) * 0.08); } }, { passive: false });

// the basket: drag a piece in (or tap to drop it on the fire)
const basket = document.getElementById('basket');
basket.addEventListener('pointerdown', e => {
  const btn = e.target.closest('button'); if (!btn) return;
  e.preventDefault();
  shell.audio.start();
  carrying = { kind: btn.dataset.kind, sx: e.clientX, sy: e.clientY, moved: false, body: null, id: e.pointerId };
  try { btn.setPointerCapture(e.pointerId); } catch (_) {}
  if (carrying.kind === 'match') { const [x, y] = toWorld(e.clientX, e.clientY); sim.strikeMatch(x, y); sound.strike(); }
});
basket.addEventListener('pointermove', e => {
  if (!carrying || e.pointerId !== carrying.id) return;
  if (Math.hypot(e.clientX - carrying.sx, e.clientY - carrying.sy) > 8) carrying.moved = true;
  const [x, y] = toWorld(e.clientX, e.clientY);
  if (carrying.kind === 'match') { if (sim.match) { sim.match.x = x; sim.match.y = y; } return; }
  if (!carrying.moved) return;
  const T = sim.tongs;
  // once it crosses into the firebox it is held in the tongs like any other piece
  if (!carrying.body && inBox(x, y) && y < H - 0.02) {
    const [cx, cy] = clampBox(x, y);
    carrying.body = spawn(carrying.kind, cx, Math.max(cy, 0.12));
    if (carrying.body && carrying.kind !== 'lighter') { T.active = true; T.down = true; T.x = cx; T.y = Math.max(cy, 0.12); sim.grab(carrying.body, T.x, T.y); }
  }
  if (carrying.body) {
    const [cx, cy] = clampBox(x, y);
    if (carrying.kind === 'lighter') { const b = carrying.body; b.x = cx; b.y = cy; b.vx = b.vy = 0; b.sleep = false; }
    else { T.vx = (cx - T.x) * 30; T.vy = (cy - T.y) * 30; T.x = cx; T.y = cy; }
  }
});
function endCarry(e) {
  if (!carrying || e.pointerId !== carrying.id) return;
  const c = carrying; carrying = null;
  if (c.kind === 'match') { if (sim.match) sim.match.held = false; return; }
  if (c.body) { if (c.kind !== 'lighter') { sim.release(); sim.tongs.down = false; } return; }
  if (!c.moved) spawn(c.kind, W * (0.35 + Math.random() * 0.3), H - 0.12, true);   // a tap: drop it on the fire
}
basket.addEventListener('pointerup', endCarry);
basket.addEventListener('pointercancel', endCarry);
basket.addEventListener('keydown', e => {
  const btn = e.target.closest('button');
  if (btn && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    if (btn.dataset.kind === 'match') { const t = sim.bodies.filter(b => b.kind === 'wood').sort((a, b) => a.y - b.y)[0]; if (t) { sim.strikeMatch(t.x, t.y - t.r - 0.008); sim.match.held = false; } }
    else spawn(btn.dataset.kind, W * (0.35 + Math.random() * 0.3), H - 0.12, true);
  }
});
function spawn(kind, x, y, drop) {
  if (kind === 'lighter') return sim.addLighter(x, y);
  if (kind === 'twig') {
    const n = drop ? 6 : 1;
    let first = null;
    for (let i = 0; i < n; i++) { const b = sim.addWood('twig', x + (Math.random() - 0.5) * 0.05, y + i * 0.012, (Math.random() - 0.5) * 0.5); first = first || b; }
    if (!drop) for (let i = 0; i < 4; i++) sim.addWood('twig', x + (Math.random() - 0.5) * 0.04, y + 0.012 * (i + 1), (Math.random() - 0.5) * 0.4);
    return first;
  }
  return sim.addWood(kind, x, y, (Math.random() - 0.5) * (drop ? 0.4 : 0.1));
}

// ---------------- sound: synthesized from the simulation ----------------
const rnd = (a, b) => a + Math.random() * (b - a);
const randn = () => { let u = 0; while (!u) u = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random()); };
const sound = (() => {
  let ac = null, roar = null, roarLP = null, hiss = null, white = null, out = null;
  const on = () => !!ac && shell.audio.on;
  function build() {
    ac = shell.audio.ctx;
    white = shell.audio.white;
    const brown = shell.audio.brown;
    out = shell.audio.bus('fire');
    const loop = (buf) => { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; s.start(0, Math.random() * 5); return s; };
    roarLP = ac.createBiquadFilter(); roarLP.type = 'lowpass'; roarLP.frequency.value = 300; roarLP.Q.value = 0.4;
    roar = ac.createGain(); roar.gain.value = 0;
    loop(brown).connect(roarLP).connect(roar).connect(out);
    const hp = ac.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 4800; hp.Q.value = 0.7;
    hiss = ac.createGain(); hiss.gain.value = 0;
    loop(white).connect(hp).connect(hiss).connect(out);
  }
  function burst(when, f, q, amp, dur, attack = 0.0012) {
    const src = ac.createBufferSource(); src.buffer = white;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
    const g = ac.createGain();
    g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(amp, when + attack); g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    src.connect(bp).connect(g).connect(out);
    src.start(when, Math.random() * 5.5, dur + 0.03);
  }
  function tone(when, f, amp, dur) {
    const o = ac.createOscillator(); o.frequency.value = f;
    const g = ac.createGain(); g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(amp, when + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g).connect(out); o.start(when); o.stop(when + dur + 0.05);
  }
  return {
    step(dt) {
      if (!ac && shell.audio.ctx) build();
      if (!on()) { sim.events.length = 0; return; }
      const now = ac.currentTime, st = sim.stats;
      const vol = tending ? 1 : 0.7;
      // events from the simulation
      let budget = 24;
      for (const ev of sim.events) {
        if (budget-- <= 0) break;
        const t = now + 0.02 + Math.random() * 0.02;
        if (ev.type === 'pop') {
          if (ev.big) { burst(t, rnd(500, 1600), rnd(1, 3), rnd(0.5, 1.0) * vol, rnd(0.05, 0.14)); if (Math.random() < 0.6) burst(t + rnd(0.02, 0.08), rnd(2000, 6000), 2, 0.2 * vol, 0.02); }
          else burst(t, rnd(1500, 7000), rnd(0.7, 4), Math.exp(randn() * 0.6) * 0.2 * vol, rnd(0.004, 0.03));
        } else if (ev.type === 'thud') {
          const e = Math.min(1, ev.e * 1.5);
          burst(t, rnd(90, 160), 0.8, 0.9 * e * vol, 0.18, 0.004);
          burst(t, rnd(600, 1200), 1.5, 0.25 * e * vol, 0.05);
          for (let i = 0; i < 3 * e; i++) burst(t + rnd(0.02, 0.2), rnd(2500, 7000), 3, 0.12 * vol, 0.01);
        } else if (ev.type === 'clink') {
          burst(t, rnd(2500, 5500), rnd(4, 9), Math.min(0.35, ev.e * 6) * vol, rnd(0.02, 0.06));
        } else if (ev.type === 'catch') {
          burst(t, 220, 0.6, 0.12 * vol, 0.4, 0.08);
        } else if (ev.type === 'break' || ev.type === 'shed') {
          burst(t, rnd(300, 900), 1.2, 0.4 * vol, 0.12, 0.003);
          for (let i = 0; i < 4; i++) burst(t + rnd(0.03, 0.3), rnd(3000, 7000), 4, 0.1 * vol, 0.012);
        }
      }
      sim.events.length = 0;
      // continuous crackle from wood heating and pyrolysing; trains of little clicks
      const rate = Math.min(40, 0.5 + st.pyro * 4000 + st.steam * 9000);
      if (Math.random() < rate * dt) {
        let t = now + 0.03 + Math.random() * dt;
        const n = Math.random() < 0.55 ? 1 : 1 + Math.floor(Math.random() * 5);
        for (let i = 0; i < n; i++) { burst(t, rnd(1500, 7000), rnd(0.7, 4), Math.exp(randn() * 0.7) * 0.16 * vol * Math.min(1, 0.3 + st.pyro * 2000), rnd(0.004, 0.03)); t += rnd(0.008, 0.09); }
      }
      // the roar of the flames and the draft through the flue; door open is louder and brighter
      const kw = st.hrr / 1000;
      roar.gain.setTargetAtTime(Math.min(0.3, 0.012 * kw + 0.3 * st.draft) * vol, now, 0.2);
      roarLP.frequency.setTargetAtTime(220 + 30 * kw + (tending ? 200 : 0), now, 0.3);
      // wet wood sizzles: steam forcing out of the ends
      hiss.gain.setTargetAtTime(Math.min(0.05, 0.004 + st.steam * 300) * vol, now, 0.3);
    },
    clank(a) { if (!on()) return; const t = ac.currentTime + 0.01; for (const f of [1210, 1873, 2690, 3820]) tone(t, f * rnd(0.98, 1.02), 0.05 * a, rnd(0.15, 0.4)); },
    strike() { if (!on()) return; const t = ac.currentTime + 0.01; burst(t, 3500, 0.8, 0.4, 0.12, 0.01); burst(t + 0.08, 900, 0.6, 0.25, 0.5, 0.05); },
  };
})();

// ---------------- status ----------------
const st1 = document.getElementById('st1'), st2 = document.getElementById('st2');
let statusT = 0;
function status() {
  const s = sim.stats;
  st1.textContent = s.status;
  const wood = sim.bodies.filter(b => b.kind === 'wood').length, coals = sim.bodies.filter(b => b.kind === 'coal').length;
  const hot = sim.bodies.reduce((m, b) => Math.max(m, ...b.segs.map(x => x.Ts)), 20);
  st2.textContent = `${(s.hrr / 1000).toFixed(1)} kW flames · hottest ${Math.round(hot)} °C · ${wood} piece${wood === 1 ? '' : 's'} of wood, ${coals} coals`;
}

// ---------------- main loop ----------------
let glow = 1, t0 = performance.now(), simCost = 0;
// let the fire settle into itself before the first frame
// (the seeded bed needs ~15 s for the wood to start gassing; run that ahead over the first frames)
let warm = 900;
function frame(dt, now, dest) {
  zoom += (zoomTarget - zoom) * (1 - Math.exp(-dt * 3.2));
  if (Math.abs(zoom - zoomTarget) < 0.001) zoom = zoomTarget;
  cam = camRect(zoom);
  const c0 = performance.now();
  if (warm > 0) { const tEnd = performance.now() + 22; while (warm > 0 && performance.now() < tEnd) { sim.step(1 / 60); warm--; } sim.events.length = 0; }
  sim.step(dt);
  simCost = simCost * 0.95 + (performance.now() - c0) * 0.05;
  sound.step(dt);
  // the room's light follows what the fire actually radiates through the front
  const target = 0.45 + Math.min(1.6, (sim.stats.rad + sim.stats.hrr * 0.15) / 4500);
  glow += (target - glow) * (1 - Math.exp(-dt / 0.15));
  const time = ((now - t0) / 1000) % 1800;
  if (bgTex) {
    uploadSim();
    drawFirebox(time, thermalOn ? 1 : 0);
    drawScreen(time, dest);
  }
  drawOverlay();
  if ((statusT += dt) > 0.4) { statusT = 0; status(); }
}
window.__fire = { sim, setTending, toScreen: (x, y) => toScreen(x, y).map(v => v / dpr), get simCost() { return simCost; } };
return {
  id: 'fire', title: 'Cabin fire',
  resize, frame,
  enter() { active = true; },
  leave() { setTending(false); active = false; },
  allowSwipe: () => !tending,
};
}
