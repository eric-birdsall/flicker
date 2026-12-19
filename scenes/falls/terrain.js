// The gorge as a signed distance field, in GLSL. One description of the rock serves everything: the picture
// of the cliff, the shadows and reflections, the stream bed the water flows around, and the ledges that
// falling water strikes. Metres; y = 0 is the pool's surface, the viewer looks toward -z.

export const LIP = 5.3;             // height of the lip above the pool
export const POOL = { x0: -8, z0: -1, size: 16 };   // the square of water that is simulated

export const NOISE = `
float h11(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h13(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float h12(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 h22(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float mixc(vec3 i, vec3 f){
  return mix(mix(mix(h13(i), h13(i + vec3(1,0,0)), f.x), mix(h13(i + vec3(0,1,0)), h13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h13(i + vec3(0,0,1)), h13(i + vec3(1,0,1)), f.x), mix(h13(i + vec3(0,1,1)), h13(i + vec3(1,1,1)), f.x), f.y), f.z); }
float n3(vec3 p){ vec3 i = floor(p), f = fract(p); return mixc(i, f*f*(3.0 - 2.0*f)); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(h12(i), h12(i+vec2(1,0)), f.x), mix(h12(i+vec2(0,1)), h12(i+vec2(1,1)), f.x), f.y); }
float fbm3(vec3 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ s += a * n3(p); p = p * 2.07 + 5.3; a *= 0.5; } return s; }
float fbm2(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ s += a * n2(p); p = p * 2.07 + 5.3; a *= 0.5; } return s; }
// noise whose cells are flat with steep edges between them: jointed, blocky rock
float blocks(vec3 p){ vec3 i = floor(p), f = fract(p); return mixc(i, smoothstep(0.3, 0.7, f)); }
`;

export const TERRAIN = `
const float LIP = ${LIP.toFixed(2)};
const int NB = 15;
// boulders: centre, then radii
const vec3 BC[NB] = vec3[NB](
  vec3(-1.35, 0.05, 1.0), vec3(1.15, -0.1, 0.95), vec3(0.15, -0.35, 0.75),
  vec3(-2.7, 0.0, 2.1), vec3(2.65, 0.1, 1.9), vec3(-3.9, 0.25, 3.5), vec3(3.9, 0.15, 3.3),
  vec3(2.0, -0.32, 4.3), vec3(-2.3, -0.28, 4.7), vec3(3.5, 0.0, 5.7), vec3(-3.3, 0.0, 6.0),
  vec3(0.35, -0.5, 5.9), vec3(2.2, -0.28, 6.7), vec3(-4.6, 0.6, 1.4), vec3(4.7, 0.7, 1.2));
const vec3 BR[NB] = vec3[NB](
  vec3(0.75, 0.62, 0.6), vec3(0.85, 0.6, 0.6), vec3(0.6, 0.6, 0.45),
  vec3(0.85, 0.5, 0.65), vec3(0.75, 0.7, 0.65), vec3(1.0, 0.85, 0.85), vec3(0.9, 0.65, 0.8),
  vec3(0.62, 0.5, 0.5), vec3(0.7, 0.45, 0.5), vec3(0.95, 0.62, 0.7), vec3(0.95, 0.75, 0.8),
  vec3(0.5, 0.42, 0.4), vec3(0.42, 0.45, 0.38), vec3(1.2, 1.3, 1.0), vec3(1.2, 1.4, 1.0));
// trees: x, z, radius, lean
const int NT = 11;
const vec4 TR[NT] = vec4[NT](
  vec4(-3.3, -2.6, .26, .05), vec4(3.6, -2.2, .3, -.04), vec4(-5.6, -1.2, .22, -.03), vec4(6.2, -.9, .24, .06),
  vec4(-1.9, -6.0, .2, .02), vec4(1.7, -7.0, .24, -.02), vec4(.2, -9.5, .22, .03), vec4(-4.6, -7.5, .28, 0.),
  vec4(4.7, -6.5, .25, .02), vec4(-6.9, 2.2, .3, .1), vec4(7.2, 2.7, .28, -.1));

float smin(float a, float b, float k){ float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h*h*k*0.25; }
float streamX(float z){ return 0.55 * sin((z - 4.0) * 0.5); }
// signed distance (roughly) to the edge of the water, seen from above
float shore(vec2 p){
  float wob = (n2(p * 0.8 + 3.0) - 0.5) * 1.1;
  float pool = length((p - vec2(0.0, 2.7)) * vec2(0.92, 1.25)) - 3.5;
  float run = max(abs(p.x - streamX(p.y)) - 2.35, 3.0 - p.y);
  return smin(pool, run, 1.6) + wob * 0.6;
}
float groundH(vec2 p){
  float s = shore(p);
  float bank = s > 0.0 ? 0.42 * s + 0.05 * s * s : max(s * 0.55, -1.0 + 0.25 * smoothstep(5.0, 8.0, p.y));
  return bank - 0.6 * exp(-dot(p - vec2(0.0, 1.9), p - vec2(0.0, 1.9)) * 0.5);
}
float cliffZ(vec3 p){
  float ax = abs(p.x + 0.2), y = p.y;
  float z = 0.75 * smoothstep(1.2, 4.0, ax) + 0.075 * max(ax - 2.6, 0.0) * max(ax - 2.6, 0.0);
  z -= 0.1 * y;                                            // leans back
  z += 0.42 * smoothstep(2.35, 1.75, y + 0.25 * sin(p.x * 1.7));   // a broken shelf part-way down
  z += 0.25 * smoothstep(0.9, 0.5, y);
  return z;
}
// returns distance; what: 0 rock, 1 ground, 2 tree
float gWhat;
float mapBase(vec3 p){
  float top = LIP + 0.45 * smoothstep(0.9, 2.2, abs(p.x)) + 0.1 * max(abs(p.x) - 2.0, 0.0) - 0.06 * p.z
            - 0.42 * (1.0 - smoothstep(0.75, 1.25, abs(p.x + 0.1 * sin(p.z * 2.0))));
  float c = p.z - cliffZ(p);
  float cl = smin(-c, top - p.y, 0.5); cl = -cl;           // the solid below the top and behind the face
  float d = cl;
  if (p.y < 2.4) for (int i = 0; i < NB; i++){
    vec3 q = p - BC[i]; vec3 r = BR[i];
    float k = length(q / r);
    d = smin(d, (k - 1.0) * min(r.x, min(r.y, r.z)) * mix(1.0, 1.0, step(1.0, k)), 0.14);
  }
  float g = (p.y - groundH(p.xz)) * 0.8;
  gWhat = g < d ? 1.0 : 0.0;
  return smin(d, g, 0.22);
}
float treeD(vec3 p){
  float d = 1e3;
  for (int i = 0; i < NT; i++){
    vec4 t = TR[i];
    vec2 c = t.xy + vec2(t.w, 0.4 * t.w) * (p.y - LIP);
    float flare = 1.0 + 0.9 * exp(-max(p.y - (t.y > 1.0 ? 1.5 : LIP + 0.4), 0.0) * 2.2);
    d = min(d, length(p.xz - c) - t.z * flare * (1.0 - 0.018 * (p.y - LIP)));
  }
  return d * 0.95;
}
float rockDisp(vec3 p){
  vec3 q = p + 0.35 * vec3(n3(p * 0.9), n3(p * 0.9 + 9.0), n3(p * 0.9 + 17.0));
  q.y += 0.12 * q.x;                                       // the beds dip a little
  float b = blocks(q * vec3(0.85, 1.75, 0.9)) * 0.5 + blocks(q * vec3(2.1, 4.1, 2.1) + 4.0) * 0.2;
  return (b - 0.33) * 0.95;
}
float map(vec3 p){
  float d = mapBase(p);
  float w = gWhat;
  if (d < 0.75){
    float big = 1.0 - smoothstep(0.3, 1.4, -p.y + 0.4);    // beds under water stay smoother
    if (w < 0.5) d -= rockDisp(p) * (p.z > 1.6 || p.y < 0.5 ? 0.36 : 1.0);
    else {                                                 // cobbles and soil
      vec2 c = p.xz * 3.1, i = floor(c); float m = 0.0;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){
        vec2 g = i + vec2(x, y), h = h22(g); vec2 e = (c - g - h) / (0.45 + 0.4 * h.yx);
        m = max(m, (1.0 - dot(e, e)) * (0.5 + 0.5 * h.x)); }
      d -= sqrt(max(m, 0.0)) * 0.1;
    }
    if (d < 0.15) d -= (fbm3(p * 5.5) - 0.47) * (w < 0.5 ? 0.11 : 0.05);
  } else d -= 0.45;
  gWhat = w;
  if (p.y > 0.3){ float t = treeD(p); if (t < d){ d = t; if (t < 0.1) d -= 0.03 * n3(vec3(p.x * 14.0, p.y * 2.2, p.z * 14.0)); gWhat = 2.0; } }
  return d;
}
vec3 mapN(vec3 p, float e){
  vec2 k = vec2(1.0, -1.0);
  return normalize(k.xyy * map(p + k.xyy*e) + k.yyx * map(p + k.yyx*e) + k.yxy * map(p + k.yxy*e) + k.xxx * map(p + k.xxx*e));
}
`;
