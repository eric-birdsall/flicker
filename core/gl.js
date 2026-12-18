// Small WebGL helpers shared by the scenes.

export function compile(gl, vsSrc, fsSrc, attribs = []) {
  const sh = (type, src) => {
    const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o);
    if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) {
      const lines = src.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n');
      console.error(gl.getShaderInfoLog(o) + '\n' + lines);
    }
    return o;
  };
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fsSrc));
  attribs.forEach((n, i) => gl.bindAttribLocation(p, i, n));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) console.error(gl.getProgramInfoLog(p));
  const U = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const u = gl.getActiveUniform(p, i); U[u.name.replace('[0]', '')] = gl.getUniformLocation(p, u.name); }
  return { p, U };
}

export function texture(gl, w, h, { internal, format, type, filter, wrap, data = null, mips = false } = {}) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, internal ?? gl.RGBA, w, h, 0, format ?? gl.RGBA, type ?? gl.UNSIGNED_BYTE, data);
  const f = filter ?? gl.LINEAR;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap ?? gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap ?? gl.CLAMP_TO_EDGE);
  return t;
}

// an offscreen render target; float targets need WebGL2 with EXT_color_buffer_float
export function target(gl, w, h, { float = false, depth = false, mips = false } = {}) {
  const T = { w, h, tex: null, fbo: gl.createFramebuffer(), depth: null };
  T.tex = float
    ? texture(gl, w, h, { internal: gl.RGBA16F, type: gl.HALF_FLOAT, mips })
    : texture(gl, w, h, { mips });
  gl.bindFramebuffer(gl.FRAMEBUFFER, T.fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, T.tex, 0);
  if (depth) {
    T.depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, T.depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, T.depth);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  T.free = () => { gl.deleteTexture(T.tex); gl.deleteFramebuffer(T.fbo); if (T.depth) gl.deleteRenderbuffer(T.depth); };
  return T;
}

// a full-screen triangle; the vertex shader gets `a` in -1..1
const fsTris = new WeakMap();   // per GL context
export function fullscreen(gl) {
  let fsTri = fsTris.get(gl);
  if (!fsTri) {
    fsTri = { vao: gl.createVertexArray(), buf: gl.createBuffer() };
    fsTris.set(gl, fsTri);
    gl.bindVertexArray(fsTri.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, fsTri.buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }
  gl.bindVertexArray(fsTri.vao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null);
}

// leave GL as every scene expects to find it
export function resetState(gl) {
  if (gl.bindVertexArray) gl.bindVertexArray(null);
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
  gl.depthMask(true); gl.colorMask(true, true, true, true);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.activeTexture(gl.TEXTURE0);
}
