// Ink renderer: a low desk by a paper screen on a rainy day, on the shared lit-mesh renderer.
// The sheet samples the paper model's view texture; the seal and the hung paintings are textures.
import { texture } from '../../core/gl.js';
import { createScene3D } from '../../core/scene3d.js';

// the room in reflections: the glowing paper screen to the left, plaster, the desk
const ENV = `
vec3 env(vec3 d){
  vec3 c = mix(uRoom * 1.3, uRoom * 2.6, smoothstep(-0.4, 0.5, d.y));
  float screen = smoothstep(0.1, 0.5, -d.x) * smoothstep(-0.15, 0.1, d.y) * smoothstep(0.85, 0.5, d.y);
  c += uSky * 2.2 * screen;
  return c;
}`;

export const MAT = {
  desk: 1, wall: 2, felt: 3, paper: 4, stone: 5, ink: 6, bamboo: 7, hair: 8, ceramic: 9, water: 10,
  screen: 11, darkwood: 12, soapstone: 13, gal0: 14, gal1: 15, gal2: 16, ferrule: 17, paste: 18, mount: 19, lattice: 20,
};

const MATERIALS = `
uniform sampler2D uView, uSeal, uGal0, uGal1, uGal2;
// a hung painting: its ink on mounted paper (the gallery textures are already composited)
vec3 gallery(sampler2D t, vec2 uv){ return texture(t, uv).rgb; }
void material(int m, vec2 uv, vec3 P, vec3 n, inout Surf s){
  vec3 vC = s.alb;
  if (m == 1) {            // paulownia desk: pale, soft grain along x
    float g = fbm(vec2(P.x * 3.0, P.z * 60.0 + fbm(P.xz * 4.0) * 3.0));
    s.alb = vec3(0.58, 0.45, 0.32) * (0.8 + 0.35 * g); s.rough = 0.5; s.spec = 0.035;
  } else if (m == 2) {     // lime plaster, warm
    s.alb = vec3(0.74, 0.7, 0.63) * (0.94 + 0.08 * fbm(P.xy * 9.0));
  } else if (m == 3) {     // grey wool felt
    s.alb = vec3(0.075, 0.078, 0.08) * (0.85 + 0.3 * vnoise(P.xz * 900.0)); s.rough = 1.0; s.spec = 0.01;
  } else if (m == 4) {     // the sheet
    vec4 v = texture(uView, uv);
    float h = v.a, ink = v.r, wet = v.g, film = v.b;
    vec3 paper = vec3(0.93, 0.91, 0.86) * (0.93 + 0.09 * h);
    // wet paper goes translucent and the felt shows through
    paper = mix(paper, vec3(0.55, 0.56, 0.55), wet * 0.3);
    // pine-soot ink: cool black, a touch lighter once dry
    vec3 inkCol = vec3(0.03, 0.033, 0.042);
    float k = clamp(ink * mix(0.93, 1.0, wet) * (0.8 + 0.42 * h), 0.0, 1.0);
    s.alb = mix(paper, inkCol, k);
    vec4 seal = texture(uSeal, uv);
    s.alb = mix(s.alb, seal.rgb, seal.a);
    s.rough = mix(0.9, 0.18, film); s.spec = mix(0.025, 0.06, film);
  } else if (m == 5) {     // slate inkstone and paper weights
    s.alb = vec3(0.09, 0.09, 0.1) * (0.85 + 0.3 * fbm(P.xz * 80.0)); s.rough = 0.45; s.spec = 0.04;
  } else if (m == 6) {     // ink or wet ink film: the vertex colour, glossy
    s.alb = vC; s.rough = 0.08; s.spec = 0.05;
  } else if (m == 7) {     // bamboo, with nodes along its length (uv.y in metres)
    float node = smoothstep(0.004, 0.0, abs(fract(uv.y * 9.0) - 0.5) - 0.47);
    s.alb = vec3(0.62, 0.5, 0.28) * (0.9 + 0.15 * vnoise(vec2(uv.x * 40.0, uv.y * 400.0))) * (1.0 - 0.25 * node);
    s.rough = 0.35; s.spec = 0.045;
  } else if (m == 8) {     // brush hair: the vertex colour says how wet and how inky
    s.alb = vC * (0.85 + 0.25 * vnoise(vec2(uv.x * 60.0, uv.y * 3.0))); s.rough = 0.55; s.spec = 0.035;
  } else if (m == 9) {     // celadon-glazed ceramic
    s.alb = vC; s.rough = 0.1; s.spec = 0.05;
  } else if (m == 10) {    // water in a dish: tinted by what's in it
    s.alb = vC; s.rough = 0.03; s.spec = 0.03;
  } else if (m == 11) {    // the paper screen, lit from outside; rain runs down the glass beyond it
    vec2 q = P.zy;
    float lattice = step(0.012, abs(fract(q.x * 4.0) - 0.5) * 2.0 - 0.0) * step(0.012, abs(fract(q.y * 3.0) - 0.5) * 2.0);
    float streak = 0.0;
    for (int i = 0; i < 3; i++) {
      float col = floor(q.x * 40.0 + float(i) * 13.0);
      float sp = 0.15 + 0.2 * hash12(vec2(col, float(i)));
      float y = fract(q.y * 1.5 + uTime * sp + hash12(vec2(col, 3.0 + float(i))));
      streak += smoothstep(0.25, 0.0, abs(fract(q.x * 40.0 + float(i) * 13.0) - 0.5)) * smoothstep(0.0, 0.12, y) * smoothstep(0.3, 0.12, y) * 0.12;
    }
    s.emit = uSky * (1.9 - streak) * (0.92 + 0.08 * fbm(q * 20.0)) * mix(0.25, 1.0, lattice);
  } else if (m == 12 || m == 20) {    // dark stained wood (20: the screen's lattice)
    float g = fbm(vec2(uv.x * 3.0, uv.y * 80.0));
    s.alb = vec3(0.16, 0.1, 0.06) * (0.75 + 0.4 * g); s.rough = 0.4; s.spec = 0.045;
  } else if (m == 13) {    // soapstone seal
    s.alb = vec3(0.62, 0.55, 0.42) * (0.85 + 0.3 * fbm(P.xy * 300.0)); s.rough = 0.3; s.spec = 0.05;
  } else if (m == 14) { s.alb = gallery(uGal0, uv); s.rough = 0.9;
  } else if (m == 15) { s.alb = gallery(uGal1, uv); s.rough = 0.9;
  } else if (m == 16) { s.alb = gallery(uGal2, uv); s.rough = 0.9;
  } else if (m == 17) {    // horn ferrule
    s.alb = vec3(0.06, 0.05, 0.045); s.rough = 0.25; s.spec = 0.05;
  } else if (m == 18) {    // cinnabar seal paste
    s.alb = vec3(0.55, 0.07, 0.04) * (0.8 + 0.3 * vnoise(P.xz * 700.0)); s.rough = 0.6;
  } else if (m == 19) {    // silk mounting around a hung painting
    s.alb = vC * (0.92 + 0.08 * vnoise(vec2(uv.x * 300.0, uv.y * 300.0))); s.rough = 0.6; s.spec = 0.04;
  }
}
`;

export function createRenderer(gl, { view, W, H }) {
  // the seal layer: red paste printed on the sheet, the same size as the sheet
  const sealTex = texture(gl, W, H, { filter: gl.LINEAR });
  const gal = [0, 1, 2].map(() => texture(gl, 1, 1, { data: new Uint8Array([236, 232, 222, 255]) }));
  let viewTex = view;
  const S = createScene3D(gl, {
    env: ENV, materials: MATERIALS,
    textures: { uView: () => viewTex, uSeal: () => sealTex, uGal0: () => gal[0], uGal1: () => gal[1], uGal2: () => gal[2] },
    shadowBox: 0.9, noShadow: [MAT.screen, MAT.lattice],
  });
  return {
    setStatic: S.setStatic, setDynamic: S.setDynamic, resize: S.resize,
    setView(t) { viewTex = t; },
    // the seal layer, from a canvas the scene draws into
    setSeal(canvas) {
      gl.bindTexture(gl.TEXTURE_2D, sealTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    },
    // a hung painting, from an image or canvas
    setGallery(i, img) {
      gl.bindTexture(gl.TEXTURE_2D, gal[i]);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    },
    draw: S.draw,
  };
}
