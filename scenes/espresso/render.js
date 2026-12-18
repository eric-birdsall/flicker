// Espresso renderer: the kitchen counter's materials, the room it reflects, the stream of coffee
// and the puck's underside drawn from the shot model, on the shared lit-mesh renderer.
import { texture } from '../../core/gl.js';
import { createScene3D } from '../../core/scene3d.js';
import { NC } from './shot.js';

// the room, as seen in reflections: a bright window to the left and behind, plaster, the counter
const ENV = `
vec3 env(vec3 d){
  vec3 c = mix(uRoom * 2.0, uRoom * 4.5, smoothstep(-0.3, 0.4, d.y));
  c *= 0.8 + 0.4 * smoothstep(-0.2, 0.6, -d.x);   // the window side of the room is brighter
  vec2 w = vec2(atan(d.x, -d.z), d.y);
  float win = smoothstep(0.08, 0.0, abs(w.x + 0.75) - 0.42) * smoothstep(0.06, 0.0, abs(w.y - 0.32) - 0.26);
  float bars = step(0.012, abs(fract((w.x + 0.75) * 3.0) - 0.5)) * step(0.01, abs(w.y - 0.32));
  c += uSky * 5.0 * win * bars;
  c += uSunCol * 0.15 * pow(max(dot(d, uSun), 0.0), 30.0);
  return c;
}`;

const MATERIALS = `
void material(int m, vec2 uv, vec3 vP, vec3 n, inout Surf s){
  vec3 vC = s.alb;
  if (m == 1) {            // honed limestone counter, faint veins
    float v = fbm(vP.xz * vec2(6.0, 14.0) + fbm(vP.xz * 3.0) * 2.0);
    s.alb = vec3(0.72, 0.69, 0.64) * (0.92 + 0.12 * v) * (1.0 - 0.12 * smoothstep(0.62, 0.66, v));
    s.rough = 0.45;
  } else if (m == 2) {     // lime plaster
    s.alb = vec3(0.78, 0.75, 0.7) * (0.93 + 0.1 * fbm(vP.xy * 12.0));
  } else if (m == 3) {     // brushed steel
    s.metal = 1.0; s.rough = 0.32;
    s.alb = vec3(0.62, 0.62, 0.63) * (0.93 + 0.07 * vnoise(vec2(vP.x * 3.0, vP.y * 900.0)));
  } else if (m == 4) {     // polished chrome
    s.metal = 1.0; s.rough = 0.06; s.alb = vec3(0.8, 0.8, 0.82);
  } else if (m == 5) {     // oiled walnut
    float g = fbm(vec2(uv.x * 2.5, uv.y * 70.0));
    s.alb = vec3(0.24, 0.14, 0.08) * (0.7 + 0.5 * g); s.rough = 0.35; s.spec = 0.05;
  } else if (m == 6) {     // black rubber and plastic
    s.alb = vec3(0.025); s.rough = 0.6;
  } else if (m == 7) {     // glazed ceramic
    s.rough = 0.12; s.spec = 0.05;
  } else if (m == 9) {     // ground coffee (the vertex colour is its colour)
    float gr = hash12(floor(vP.xz * 2600.0) + floor(vP.y * 2600.0));
    s.alb = vC * (0.75 + 0.5 * gr); s.rough = 0.95;
  } else if (m == 10) {    // roasted beans: a little oily sheen
    s.alb = vC * (0.85 + 0.25 * vnoise(vP.xz * 900.0)); s.rough = 0.4; s.spec = 0.045;
  } else if (m == 11) {    // the window glass, seen directly: bright sky beyond
    s.emit = uSky * 4.5 * (0.9 + 0.1 * vnoise(vP.xy * 3.0));
  } else if (m == 12) {    // gauge face: ivory with ticks from 0 to 15 bar
    vec2 q = uv - 0.5; float a = atan(q.x, q.y), r = length(q);
    float arc = smoothstep(2.4, 2.35, abs(a));
    float t = fract((a + 2.4) / 4.8 * 15.0 + 0.5);
    float tick = arc * step(0.36, r) * step(r, 0.45) * smoothstep(0.08, 0.0, abs(t - 0.5));
    float nine = smoothstep(0.03, 0.0, abs(a - (9.0 / 15.0 * 4.8 - 2.4))) * step(0.3, r) * step(r, 0.46);
    s.alb = vec3(0.9, 0.87, 0.8) * (1.0 - 0.85 * tick);
    s.alb = mix(s.alb, vec3(0.6, 0.1, 0.05), nine * 0.8);
    s.rough = 0.2; s.spec = 0.05;
  } else if (m == 13) {    // matte black powder-coated metal
    s.alb = vec3(0.035, 0.035, 0.038); s.rough = 0.5; s.spec = 0.04;
  } else if (m == 14) {    // the bed / puck, drawn from the model's texture
    vec4 t = texture(uPuck, uv);
    float gr = hash12(floor(uv * 260.0));
    s.alb = t.rgb * (0.8 + 0.4 * gr); s.rough = mix(0.95, 0.35, t.a); s.spec = mix(0.02, 0.05, t.a);
  } else if (m == 15) {    // the coffee in the cup: crema on top
    float swirl = fbm(uv * 9.0 + vec2(sin(uTime * 0.2), cos(uTime * 0.17)) * 0.3);
    s.alb = mix(vC, vC * vec3(1.25, 1.1, 0.85), smoothstep(0.4, 0.7, swirl));
    s.alb *= 0.9 + 0.2 * smoothstep(0.45, 0.5, length(uv - 0.5));
    s.rough = 0.25; s.spec = 0.04;
  } else if (m == 16) {    // linen towel
    s.alb = vC * (0.85 + 0.15 * step(0.5, fract(uv.x * 60.0)) * step(0.5, fract(uv.y * 60.0)));
  }
}
`;

// the stream and drops of coffee: camera-facing ribbons and blobs, see-through at their thin edges
const VS_LIQ = `
in vec3 aP; in vec4 aD;   // aD: across (-1..1), along (0..1), strength, crema
out vec4 vD; out vec3 vP;
void main(){ vD = aD; vP = aP; gl_Position = uVP * vec4(aP, 1.0); }`;
const FS_LIQ = `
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
  // flecks of crema running down the stream
  float stripe = smoothstep(0.2, 0.9, vnoise(vec2(vD.y * 14.0 - uTime * 9.0, x * 1.5)));
  c = mix(c, vec3(0.55, 0.33, 0.15), stripe * vD.w * 0.35);
  vec3 n = normalize(vec3(x, 0.0, sqrt(edge)));
  float light = 0.55 + 0.45 * max(n.x * 0.5 + 0.5, 0.0);
  vec3 col = c * (uSunCol * 0.35 + uRoom * 2.0) * light;
  col += vec3(1.0, 0.95, 0.88) * smoothstep(0.82, 1.0, 1.0 - abs(x + 0.4)) * 0.25;   // a soft highlight from the window side
  oC = vec4(col, clamp(edge * 3.0, 0.0, 1.0) * 0.96);
}`;

export function createRenderer(gl) {
  // the puck texture: NC × NC columns, upsampled
  const PT = 64;
  const puckTex = texture(gl, PT, PT, { internal: gl.RGBA8, filter: gl.LINEAR });
  const puckBuf = new Uint8Array(PT * PT * 4);
  const S = createScene3D(gl, {
    env: ENV, materials: MATERIALS,
    uniforms: 'uniform sampler2D uPuck;\n',
    textures: { uPuck: () => puckTex },
  });
  const liqProg = S.compile(VS_LIQ, FS_LIQ, ['aP', 'aD']);
  const liq = S.meshVao([3, 4]);

  return {
    setStatic: S.setStatic,
    setDynamic: S.setDynamic,
    setLiquid(d) { S.upload(liq, d); },
    // colour and wetness per column, for the bed on top or the puck seen from below
    setPuck(fn) {
      for (let j = 0; j < PT; j++) for (let i = 0; i < PT; i++) {
        const c = fn(i / PT * NC, j / PT * NC), o = (i + j * PT) * 4;
        puckBuf[o] = c[0] * 255; puckBuf[o + 1] = c[1] * 255; puckBuf[o + 2] = c[2] * 255; puckBuf[o + 3] = c[3] * 255;
      }
      gl.bindTexture(gl.TEXTURE_2D, puckTex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, PT, PT, gl.RGBA, gl.UNSIGNED_BYTE, puckBuf);
    },
    resize: S.resize,
    draw(V, dest, outW, outH) {
      S.draw(V, dest, outW, outH, use => {
        if (!liq.n) return;
        use(liqProg);
        gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        gl.bindVertexArray(liq.vao); gl.drawArrays(gl.TRIANGLES, 0, liq.n);
        gl.depthMask(true); gl.disable(gl.BLEND);
      });
    },
  };
}
