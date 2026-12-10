import { Prefs } from './storage.js';
export const SHADERS = [
  { id: 'none',      label: 'Off',              preview: 'linear-gradient(135deg, #18181b, #27272a)' },
  { id: 'aurora',    label: 'Aurora',           preview: 'linear-gradient(135deg, #06283d, #0f766e, #4c1d95)' },
  { id: 'starfield', label: 'Cosmic Starfield', preview: 'linear-gradient(135deg, #020617, #0f172a, #1e1b4b)' },
  { id: 'mesh',      label: 'Obsidian Mesh',    preview: 'linear-gradient(135deg, #09090b, #312e81, #831843)' },
  { id: 'fog',       label: 'Ethereal Fog',     preview: 'linear-gradient(135deg, #0c1220, #1e293b, #334155)' },
];
const VERTEX_SRC = `
attribute vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;
const FRAGMENT_SHADERS = {
  aurora: `
precision mediump float;
uniform vec2 u_res;
uniform float u_time;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p *= 2.02;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res.xy;
  float t = u_time * 0.14;
  vec3 bg = mix(vec3(0.02, 0.04, 0.09), vec3(0.05, 0.09, 0.18), uv.y);

  float wave1 = sin(uv.x * 3.2 + t * 1.4 + fbm(vec2(uv.x * 2.5, t)) * 2.2);
  float band1 = exp(-abs(uv.y - 0.58 - wave1 * 0.14) * 5.5);

  float wave2 = cos(uv.x * 2.4 - t * 1.1 + fbm(vec2(uv.x * 3.1 + 4.0, t * 0.8)) * 2.0);
  float band2 = exp(-abs(uv.y - 0.44 - wave2 * 0.16) * 4.8);

  vec3 col1 = vec3(0.08, 0.82, 0.65) * band1 * 0.65;
  vec3 col2 = vec3(0.45, 0.25, 0.88) * band2 * 0.55;
  vec3 col = bg + col1 + col2;
  gl_FragColor = vec4(col, 1.0);
}
`,
  starfield: `
precision mediump float;
uniform vec2 u_res;
uniform float u_time;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float starLayer(vec2 uv, float scale, float t) {
  vec2 gv = fract(uv * scale) - 0.5;
  vec2 id = floor(uv * scale);
  float n = hash21(id);
  if (n < 0.72) return 0.0;
  vec2 offset = vec2(hash21(id + 13.7), hash21(id + 29.3)) - 0.5;
  float d = length(gv - offset * 0.65);
  float twinkle = 0.55 + 0.45 * sin(t * (1.5 + n * 3.0) + n * 6.28);
  float size = mix(0.015, 0.045, fract(n * 19.1));
  return smoothstep(size, 0.0, d) * twinkle;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * u_res.xy) / u_res.y;
  float t = u_time * 0.22;

  vec3 col = mix(vec3(0.01, 0.02, 0.06), vec3(0.06, 0.04, 0.14), gl_FragCoord.y / u_res.y);
  float nebula = sin(uv.x * 2.5 + t * 0.3) * cos(uv.y * 2.1 - t * 0.2);
  col += vec3(0.09, 0.06, 0.18) * smoothstep(-0.2, 0.9, nebula) * 0.55;

  float s1 = starLayer(uv + vec2(t * 0.012, t * 0.006), 14.0, u_time);
  float s2 = starLayer(uv + vec2(t * 0.024, -t * 0.008), 26.0, u_time * 1.2);
  float s3 = starLayer(uv + vec2(-t * 0.008, t * 0.015), 42.0, u_time * 0.8);

  col += vec3(0.88, 0.94, 1.0) * (s1 * 0.9 + s2 * 0.6 + s3 * 0.35);
  gl_FragColor = vec4(col, 1.0);
}
`,
  mesh: `
precision mediump float;
uniform vec2 u_res;
uniform float u_time;

void main() {
  vec2 uv = gl_FragCoord.xy / u_res.xy;
  float t = u_time * 0.18;

  vec2 p = uv * 2.0 - 1.0;
  p.x *= u_res.x / u_res.y;

  float d1 = length(p - vec2(sin(t * 0.8) * 0.7, cos(t * 0.6) * 0.45));
  float d2 = length(p - vec2(cos(t * 0.5) * 0.8, sin(t * 0.9) * 0.5));
  float d3 = length(p - vec2(sin(t * 0.4 + 2.0) * 0.6, cos(t * 0.7 + 1.0) * 0.6));

  vec3 col = vec3(0.03, 0.03, 0.05);
  col += vec3(0.24, 0.18, 0.62) * exp(-d1 * 1.9) * 0.75;
  col += vec3(0.62, 0.14, 0.42) * exp(-d2 * 2.1) * 0.6;
  col += vec3(0.08, 0.45, 0.68) * exp(-d3 * 2.2) * 0.55;

  gl_FragColor = vec4(col, 1.0);
}
`,
  fog: `
precision mediump float;
uniform vec2 u_res;
uniform float u_time;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p *= 2.0;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res.xy;
  float t = u_time * 0.07;

  vec2 q = vec2(fbm(uv * 2.2 + vec2(t, t * 0.6)), fbm(uv * 2.2 + vec2(5.2, 1.3 - t * 0.4)));
  float f = fbm(uv * 2.5 + q * 1.4 + vec2(-t * 0.5, t * 0.3));

  vec3 base = vec3(0.03, 0.05, 0.09);
  vec3 mid  = vec3(0.11, 0.17, 0.27);
  vec3 hi   = vec3(0.28, 0.37, 0.48);

  vec3 col = mix(base, mid, smoothstep(0.2, 0.65, f));
  col = mix(col, hi, smoothstep(0.62, 0.95, f) * 0.55);
  gl_FragColor = vec4(col, 1.0);
}
`,
};
let canvasEl = null;
let gl = null;
let program = null;
let rafId = 0;
let activeShader = 'none';
let startTime = 0;
let resizeBound = false;
let visibilityBound = false;
function compileShader(context, type, source) {
  const shader = context.createShader(type);
  if (!shader) return null;
  context.shaderSource(shader, source);
  context.compileShader(shader);
  if (!context.getShaderParameter(shader, context.COMPILE_STATUS)) {
    console.warn('[shaders] compile error:', context.getShaderInfoLog(shader));
    context.deleteShader(shader);
    return null;
  }
  return shader;
}
function buildProgram(context, fragSrc) {
  const vs = compileShader(context, context.VERTEX_SHADER, VERTEX_SRC);
  const fs = compileShader(context, context.FRAGMENT_SHADER, fragSrc);
  if (!vs || !fs) return null;
  const prog = context.createProgram();
  context.attachShader(prog, vs);
  context.attachShader(prog, fs);
  context.linkProgram(prog);
  context.deleteShader(vs);
  context.deleteShader(fs);
  if (!context.getProgramParameter(prog, context.LINK_STATUS)) {
    context.deleteProgram(prog);
    return null;
  }
  return prog;
}
function resizeCanvas() {
  if (!canvasEl) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5) * 0.75;
  const w = Math.max(1, Math.floor(window.innerWidth * dpr));
  const h = Math.max(1, Math.floor(window.innerHeight * dpr));
  if (canvasEl.width !== w || canvasEl.height !== h) {
    canvasEl.width = w;
    canvasEl.height = h;
  }
  if (gl) gl.viewport(0, 0, canvasEl.width, canvasEl.height);
}
function stopLoop() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
}
function startLoop() {
  stopLoop();
  if (!gl || !program || activeShader === 'none' || document.hidden) return;
  const uRes = gl.getUniformLocation(program, 'u_res');
  const uTime = gl.getUniformLocation(program, 'u_time');
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const speed = reducedMotion ? 0.15 : 1.0;
  const renderFrame = (now) => {
    if (!gl || !program || activeShader === 'none' || document.hidden) {
      rafId = 0;
      return;
    }
    const elapsed = ((now - startTime) / 1000) * speed;
    gl.uniform2f(uRes, canvasEl.width, canvasEl.height);
    gl.uniform1f(uTime, elapsed);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    rafId = requestAnimationFrame(renderFrame);
  };
  rafId = requestAnimationFrame(renderFrame);
}
function ensureWebGL() {
  if (!canvasEl) canvasEl = document.getElementById('shader-layer');
  if (!canvasEl) return false;
  if (!gl) {
    gl = canvasEl.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' });
    if (!gl) return false;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  }
  return true;
}
export function applyShader(shaderId) {
  const valid = SHADERS.some((s) => s.id === shaderId) ? shaderId : 'none';
  activeShader = valid;
  if (!canvasEl) canvasEl = document.getElementById('shader-layer');
  if (!canvasEl) return;
  if (valid === 'none') {
    stopLoop();
    document.body.classList.remove('has-shader');
    canvasEl.classList.remove('is-active');
    return;
  }
  if (!ensureWebGL()) {
    document.body.classList.remove('has-shader');
    return;
  }
  if (program) {
    gl.deleteProgram(program);
    program = null;
  }
  program = buildProgram(gl, FRAGMENT_SHADERS[valid]);
  if (!program) return;
  gl.useProgram(program);
  const posLoc = gl.getAttribLocation(program, 'a_pos');
  gl.enableVertexAttribArray(posLoc);
  gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
  resizeCanvas();
  startTime = performance.now();
  document.body.classList.add('has-shader');
  canvasEl.classList.add('is-active');
  startLoop();
}
export async function setShaderBackground(shaderId) {
  const valid = SHADERS.some((s) => s.id === shaderId) ? shaderId : 'none';
  await Prefs.set('shaderBg', valid);
  applyShader(valid);
}
export async function initShaderBackground() {
  const saved = await Prefs.get('shaderBg');
  applyShader(saved || 'none');
  if (!resizeBound) {
    resizeBound = true;
    window.addEventListener('resize', resizeCanvas);
  }
  if (!visibilityBound) {
    visibilityBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopLoop();
      else if (activeShader !== 'none') startLoop();
    });
  }
  Prefs.onChange((changes) => {
    if ('shaderBg' in changes) {
      applyShader(changes.shaderBg || 'none');
    }
  });
}
