// Small matrix and mesh-building helpers shared by the 3D scenes.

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
    cyl(p0, p1, r0, r1, col, m, seg = 10, caps = true) {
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
        // end caps, so a cylinder seen end-on is solid rather than a hollow tube
        if (caps) {
          const nb = t.map(v => -v);
          if (r0 > 0) B.tri(p0, q01, q00, col, m, [0, 0], [0, 0], [0, 0], nb);
          if (r1 > 0) B.tri(p1, q10, q11, col, m, [0, 0], [0, 0], [0, 0], t);
        }
      }
    },
    f32() { return new Float32Array(a); },
  };
  return B;
}
