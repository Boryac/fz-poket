// flowlight.ts — 移植自 openpack src/flowlight.js 的撕缝流光 WebGL1 overlay。
// 独立 canvas + 自有 rAF；无 WebGL 时返回 null（调用方降级 SVG glow）。
// 3D 主路径把撕缝投影到屏幕坐标喂入；2D fallback 直接喂 viewBox 坐标。
// 参考: vendor/openpack/src/flowlight.js (无许可证, 学习项目复用)

export interface FlowLight {
  setViewBox(w: number, h: number): void;
  resize(): void;
  setPath(pts: Array<{ x: number; y: number }>, openW: number): void;
  stop(): void;
  destroy(): void;
}

const VERT = `
attribute vec2 aPos;
attribute float aU;
attribute float aV;
attribute float aTaper;
uniform vec2 uVB;
varying float vU; varying float vV; varying float vTaper;
void main() {
  vU = aU; vV = aV; vTaper = aTaper;
  vec2 clip = vec2(aPos.x / uVB.x * 2.0 - 1.0, 1.0 - aPos.y / uVB.y * 2.0);
  gl_Position = vec4(clip, 0.0, 1.0);
}`;

const FRAG = `
precision mediump float;
varying float vU; varying float vV; varying float vTaper;
uniform float uTime;
uniform vec3 uColor;
void main() {
  float edge = max(0.0, 1.0 - abs(vV));
  float body = pow(edge, 1.6);
  float hot  = pow(edge, 3.5);
  float streak = 0.5 + 0.5 * sin(vU * 16.0 - uTime * 7.5);
  streak *= 0.6 + 0.4 * sin(vU * 8.0 - uTime * 3.3);
  float g = 0.5 + 0.5 * sin(vU * 11.0 - uTime * 10.0);
  float glint = smoothstep(0.55, 1.0, g) * g;
  float breathe = 0.85 + 0.2 * sin(uTime * 2.6);
  float i = body * (1.0 + 1.2 * streak) * breathe * vTaper;
  i += body * glint * 1.5 * vTaper;
  i += hot * 1.1 * vTaper;
  vec3 white = vec3(1.0, 1.0, 0.96);
  vec3 col = mix(uColor, white, pow(edge, 1.4));
  col += hot * vec3(0.5, 0.5, 0.55);
  gl_FragColor = vec4(col * i, i);
}`;

const W0 = 38;
const GAP = 10;

export function createFlowLight(canvas: HTMLCanvasElement, color: [number, number, number] = [1.0, 0.8, 0.38]): FlowLight | null {
  let gl: WebGLRenderingContext | null = null;
  try {
    const opts = { premultipliedAlpha: false, alpha: true, antialias: false };
    gl = (canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts)) as WebGLRenderingContext | null;
  } catch {
    return null;
  }
  if (!gl) return null;
  const GL = gl;

  const compile = (type: number, src: string): WebGLShader | null => {
    const s = GL.createShader(type);
    if (!s) return null;
    GL.shaderSource(s, src);
    GL.compileShader(s);
    if (!GL.getShaderParameter(s, GL.COMPILE_STATUS)) return null;
    return s;
  };
  const vs = compile(GL.VERTEX_SHADER, VERT);
  const fs = compile(GL.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) return null;
  const prog = GL.createProgram();
  if (!prog) return null;
  GL.attachShader(prog, vs);
  GL.attachShader(prog, fs);
  GL.linkProgram(prog);
  if (!GL.getProgramParameter(prog, GL.LINK_STATUS)) return null;
  GL.useProgram(prog);

  const aPos = GL.getAttribLocation(prog, 'aPos');
  const aU = GL.getAttribLocation(prog, 'aU');
  const aV = GL.getAttribLocation(prog, 'aV');
  const aTaper = GL.getAttribLocation(prog, 'aTaper');
  const uVB = GL.getUniformLocation(prog, 'uVB');
  const uTime = GL.getUniformLocation(prog, 'uTime');
  const uColor = GL.getUniformLocation(prog, 'uColor');

  const buf = GL.createBuffer();
  const STRIDE = 5 * 4;
  GL.bindBuffer(GL.ARRAY_BUFFER, buf);
  GL.enableVertexAttribArray(aPos);
  GL.vertexAttribPointer(aPos, 2, GL.FLOAT, false, STRIDE, 0);
  GL.enableVertexAttribArray(aU);
  GL.vertexAttribPointer(aU, 1, GL.FLOAT, false, STRIDE, 8);
  GL.enableVertexAttribArray(aV);
  GL.vertexAttribPointer(aV, 1, GL.FLOAT, false, STRIDE, 12);
  GL.enableVertexAttribArray(aTaper);
  GL.vertexAttribPointer(aTaper, 1, GL.FLOAT, false, STRIDE, 16);
  GL.enable(GL.BLEND);
  GL.blendFunc(GL.SRC_ALPHA, GL.ONE);
  GL.clearColor(0, 0, 0, 0);
  GL.uniform3f(uColor, color[0], color[1], color[2]);

  let vb = { w: 300, h: 500 };
  let path: Array<{ x: number; y: number }> = [];
  let openW = 0;
  let raf: number | null = null;
  let t0: number | null = null;
  let lost = false;

  const onLost = (e: Event): void => { e.preventDefault(); lost = true; stop(); };
  canvas.addEventListener('webglcontextlost', onLost);

  function setViewBox(w: number, h: number): void { if (w && h) vb = { w, h }; }

  function resize(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, Math.round(r.width * dpr));
    canvas.height = Math.max(1, Math.round(r.height * dpr));
    GL.viewport(0, 0, canvas.width, canvas.height);
  }

  function buildMesh(t: number): Float32Array | null {
    const n = path.length;
    if (n < 2) return null;
    const cum = [0];
    let total = 0;
    for (let i = 1; i < n; i++) {
      total += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
      cum.push(total);
    }
    if (total < 1) return null;
    const open = Math.max(0, Math.min(1, openW / GAP));
    const verts = new Float32Array(n * 2 * 5);
    let o = 0;
    for (let i = 0; i < n; i++) {
      const a = path[Math.max(0, i - 1)];
      const b = path[Math.min(n - 1, i + 1)];
      let nx = -(b.y - a.y);
      let ny = b.x - a.x;
      const L = Math.hypot(nx, ny) || 1;
      nx /= L; ny /= L;
      const s = cum[i] / total;
      let flow = 0.5 + 0.34 * Math.sin(s * 9.0 - t * 3.0) + 0.18 * Math.sin(s * 17.0 + t * 2.0 + 1.7);
      flow = Math.max(0.3, Math.min(1.0, flow));
      const tip = s < 0.7 ? 1 : Math.max(0, 1 - (s - 0.7) / 0.3);
      const hw = W0 * flow * tip * (0.65 + 0.35 * open);
      const taper = (0.5 + 0.5 * open) * tip;
      const px = path[i].x;
      const py = path[i].y;
      verts[o++] = px + nx * hw; verts[o++] = py + ny * hw; verts[o++] = s; verts[o++] = -1; verts[o++] = taper;
      verts[o++] = px - nx * hw; verts[o++] = py - ny * hw; verts[o++] = s; verts[o++] = 1; verts[o++] = taper;
    }
    return verts;
  }

  function frame(ts: number): void {
    if (lost) { raf = null; return; }
    if (t0 == null) t0 = ts;
    const t = (ts - t0) / 1000;
    GL.clear(GL.COLOR_BUFFER_BIT);
    const mesh = buildMesh(t);
    if (mesh) {
      GL.uniform2f(uVB, vb.w, vb.h);
      GL.uniform1f(uTime, t);
      GL.bindBuffer(GL.ARRAY_BUFFER, buf);
      GL.bufferData(GL.ARRAY_BUFFER, mesh, GL.DYNAMIC_DRAW);
      GL.drawArrays(GL.TRIANGLE_STRIP, 0, mesh.length / 5);
    }
    raf = requestAnimationFrame(frame);
  }

  function setPath(pts: Array<{ x: number; y: number }>, w: number): void {
    path = pts || [];
    openW = w || 0;
    if (!lost && path.length >= 2 && raf == null) raf = requestAnimationFrame(frame);
  }

  function stop(): void {
    path = [];
    openW = 0;
    if (raf != null) { cancelAnimationFrame(raf); raf = null; }
    t0 = null;
    try { GL.clear(GL.COLOR_BUFFER_BIT); } catch { /* context gone */ }
  }

  function destroy(): void {
    stop();
    canvas.removeEventListener('webglcontextlost', onLost);
  }

  return { setViewBox, resize, setPath, stop, destroy };
}