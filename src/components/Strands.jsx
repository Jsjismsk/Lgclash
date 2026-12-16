// React Bits Strands (JS + CSS), adapted for a mobile WebView.
// See THIRD_PARTY_NOTICES.txt for the original component's license.
import { requestSceneFrame, cancelSceneFrame } from "../theme/sceneFrames";
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { defaultColors } from '../theme/palette';
import './Strands.css';

const VERT = `#version 300 es
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0);
}
`;

const FRAG = `#version 300 es
precision highp float;

uniform vec2 uResolution;
uniform vec3 uMotion;
uniform float uLevel;
uniform vec3 uColors[7];
uniform float uNeutral;
uniform int uCount;
uniform float uAmplitude;
uniform float uWaviness;
uniform float uThickness;
uniform float uGlow;
uniform float uTaper;
uniform float uSpread;
uniform float uHueShift;
uniform float uIntensity;
uniform float uSaturation;
uniform float uScale;
uniform float uGlass;
uniform float uRadius;
uniform float uRefraction;
uniform float uDispersion;
uniform float uRim;
uniform vec2 uLean;
uniform float uIntro;
uniform float uPulse;
uniform float uLight;
uniform float uOpacity;

out vec4 fragColor;

// Squaring via pow is undefined for negative arguments on mobile GPUs.
float sq(float x) { return x * x; }
const float PI = 3.14159265;

vec3 hueRotate(vec3 c, float a) {
  const mat3 toYiq = mat3(0.299, 0.596, 0.211, 0.587, -0.274, -0.523, 0.114, -0.322, 0.312);
  const mat3 toRgb = mat3(1.0, 1.0, 1.0, 0.956, -0.272, -1.106, 0.621, -0.647, 1.703);
  vec3 yiq = toYiq * c;
  float ca = cos(a);
  float sa = sin(a);
  yiq.yz = mat2(ca, sa, -sa, ca) * yiq.yz;
  return max(toRgb * yiq, 0.0);
}

vec3 grade(vec3 c) {
  float g = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = clamp(mix(vec3(g), c, 1.5 * uSaturation), 0.0, 1.0);
  return hueRotate(c, uHueShift * 6.2831853);
}

vec3 lightInk(vec3 L, float halo, vec3 body) {
  vec3 Lg = grade(L);
  float lum = dot(Lg, vec3(0.2126, 0.7152, 0.0722));
  float cov = 1.0 - exp(-lum * 2.6);
  vec3 hue = Lg / max(max(Lg.r, max(Lg.g, Lg.b)), 1e-4);
  float white = pow(clamp(min(hue.r, min(hue.g, hue.b)), 0.0, 1.0), 1.4);
  vec3 ink = pow(hue, vec3(2.2)) * 0.88;
  float coreAmt = white * smoothstep(0.05, 2.2, lum) * 0.92;
  vec3 cream = mix(mix(uColors[3], vec3(1.0), 0.3), vec3(1.0, 0.985, 0.95), smoothstep(1.2, 3.5, lum));
  vec3 c = mix(body, vec3(0.66, 0.69, 0.76), halo * 0.32);
  c = mix(c, ink, cov * (1.0 - white));
  c = mix(c, cream, clamp(coreAmt, 0.0, 1.0));
  // On frosted glass, a near-white or black palette needs a contrasting
  // silver edge to keep the silhouette of each strand.
  float luma = dot(L, vec3(0.2126, 0.7152, 0.0722));
  vec3 shade = vec3(0.23, 0.26, 0.31) + 0.4 * smoothstep(0.2, 1.0, uColors[3].g);
  vec3 silver = mix(body, shade, smoothstep(0.0, 0.38, luma));
  silver = mix(silver, vec3(1.0), smoothstep(0.3, 1.9, luma));
  return mix(c, silver, uNeutral);
}

float sstep(float a, float b, float x) {
  float t = clamp((x - a) / (b - a), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

float erfa(float x) {
  float a = abs(x);
  float t = 1.0 / (1.0 + 0.3275911 * a);
  float y = 1.0 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-a * a);
  return x < 0.0 ? -y : y;
}

vec3 grad4(vec3 c0, vec3 c1, vec3 c2, vec3 c3, float p1, float p2, float f) {
  vec3 c = mix(c0, c1, sstep(0.0, p1, f));
  c = mix(c, c2, sstep(p1, p2, f));
  return mix(c, c3, sstep(p2, 1.0, f));
}

float smaxk(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(a, b, h) + k * h * (1.0 - h);
}

vec2 sheetW(float tt, float H, float sig, float sigB, float ridges) {
  float ew = 0.04 * uThickness;
  float res0;
  float res1;
  for (int pass = 0; pass < 2; pass++) {
    float sg = pass == 0 ? sig : sigB;
    float fill = 0.5 * (erfa(tt / sg) - erfa((tt - H) / sg)) / H;
    float se = sqrt(sg * sg + 0.25 * ew * ew * H * H);
    float de = (tt - H + 0.5 * ew * H) / se;
    float eg = exp(-de * de) / (se * 1.7724539);
    float rgw = sqrt(sg * sg + 0.0025 * H * H);
    float d1 = (tt - 0.45 * H) / rgw;
    float d2 = (tt - 0.241 * H) / rgw;
    float rid = 0.04 * (exp(-d1 * d1) * step(1.5, ridges) + 0.7 * exp(-d2 * d2) * step(2.5, ridges)) / (rgw * 1.7724539);
    float v = 0.6 * fill * (1.0 - 0.55 * uLight) + (1.6 * ew * 0.886 * eg + rid) * (1.0 + 1.3 * uLight);
    if (pass == 0) res0 = v;
    else res1 = v;
  }
  return vec2(res0, res1);
}

float axis(float x) {
  float a = uAmplitude;
  return -0.2318 + uLean.y * 0.06 + (-0.2394 + uLean.x * 0.1) * x + 0.2815 * a * x * x + 0.3368 * a * x * x * x;
}

float softp(float z) {
  return 0.03 * log(1.0 + exp(clamp(z / 0.03, -60.0, 60.0)));
}

vec3 light(vec2 u, float fp, float bend, float level, out float halo) {
  float amp = level < 0.65 ? mix(0.25, 1.0, sstep(0.0, 0.65, level)) : mix(1.0, 1.12, (level - 0.65) / 0.35);
  float grow = clamp((amp - 0.25) / 0.75, 0.0, 1.25);
  float x = u.x / uScale;
  float uy = u.y;
  float ya = axis(x);
  float taper = max(uTaper, 0.05);
  float bx = 0.0437 + uMotion.z + uLean.x * 0.08;
  float bump = exp(-sq((x - bx) / (0.6879 * taper)));
  float hW = 0.02 + softp(-0.12 + 0.5324 * uAmplitude * grow * uMotion.y * bump - 0.02);
  float k = 1.0 * uWaviness;
  float cphi = cos(0.5 * PI + k * (x + 0.0664) + uMotion.x);
  float envC = (0.0886 + 0.3 * exp(-sq((x - 0.0634) / 0.6873))) * uSpread * grow;
  float hC = -envC * tanh(cphi / 0.6);
  float th = 0.051 * uThickness * exp(-sq(cphi / 0.5));
  float sig = sqrt(sq(0.005 + 0.05 * bend) + fp * fp + th * th);
  float sigB = sqrt(0.0064 * max(uGlow, 0.05) * max(uGlow, 0.05) + fp * fp + th * th);
  float mend = exp(-pow(abs((x + 0.0421) / (0.4235 * taper)), 2.2689));
  vec3 red = uColors[0];
  vec3 orange = uColors[1];
  vec3 amber = uColors[2];
  vec3 warmWhite = uColors[3];
  vec3 cyan = uColors[4];
  vec3 blue = uColors[5];
  vec3 deep = uColors[6];
  vec3 orangeEdge = orange * vec3(1.0, 0.85, 0.77);
  vec3 coolCore = mix(warmWhite, vec3(1.0, 1.0, 0.7), 0.6);
  vec3 mint = clamp(mix(cyan, warmWhite, 0.35) * vec3(0.92, 1.05, 0.95), 0.0, 1.0);
  float ridges = float(uCount);
  float glow = max(uGlow, 0.0);
  vec3 L = vec3(0.0);
  vec3 Lb = vec3(0.0);
  {
    float H = max(abs(hW), 1e-4);
    float tt = uy - ya;
    vec2 w = sheetW(tt, H, sig, sigB, ridges);
    float f = clamp(tt / H, 0.0, 1.0);
    vec3 c = grad4(warmWhite, amber, orange, orangeEdge, 0.2351, 0.5643, f);
    c = mix(c, red, sstep(0.75, 1.0, f) * sstep(0.196, 0.3376, hW));
    vec3 mean = (grad4(warmWhite, amber, orange, orangeEdge, 0.2351, 0.5643, 0.1) + grad4(warmWhite, amber, orange, orangeEdge, 0.2351, 0.5643, 0.35) + grad4(warmWhite, amber, orange, orangeEdge, 0.2351, 0.5643, 0.6) + grad4(warmWhite, amber, orange, orangeEdge, 0.2351, 0.5643, 0.9)) * 0.25;
    L += mix(c, mean, sstep(0.3, 1.2, sig / H)) * (w.x * 0.2101 * mend);
    Lb += mix(c, mean, sstep(0.3, 1.2, sigB / H)) * (w.y * 0.2101 * mend);
  }
  {
    float H = max(abs(hC), 1e-4);
    float tt = (uy - ya) * (hC >= 0.0 ? 1.0 : -1.0);
    vec2 w = sheetW(tt, H, sig, sigB, 1.0);
    float f = clamp(tt / H, 0.0, 1.0);
    vec3 c = grad4(coolCore, cyan, blue, deep, 0.15, 0.7931, f);
    vec3 mean = (grad4(coolCore, cyan, blue, deep, 0.15, 0.7931, 0.1) + grad4(coolCore, cyan, blue, deep, 0.15, 0.7931, 0.35) + grad4(coolCore, cyan, blue, deep, 0.15, 0.7931, 0.6) + grad4(coolCore, cyan, blue, deep, 0.15, 0.7931, 0.9)) * 0.25;
    L += mix(c, mean, sstep(0.3, 1.2, sig / H)) * (w.x * 0.28 * mend);
    Lb += mix(c, mean, sstep(0.3, 1.2, sigB / H)) * (w.y * 0.28 * mend);
  }
  vec3 G = vec3(0.0);
  float wh = sqrt(0.0256 + envC * envC * cphi * cphi);
  float dg = (uy - ya) / wh;
  G += vec3(1.0, 0.97, 0.92) * (exp(-dg * dg) * 0.0315 / wh * mend * glow);
  float nx = -0.0664 - uMotion.x / k + 0.2168;
  float bxx = (x - nx) / 0.1849;
  float byy = (uy - axis(nx) - 0.0333) / (0.0544 * mix(0.7, 1.0, min(amp, 1.0)));
  G += mint * (exp(-bxx * bxx - byy * byy) * 1.4 * glow * sstep(0.0, 0.6, amp));
  float hb = (uy - ya - 0.3 * hW) / (0.07 + 0.45 * hW + 0.3 * envC);
  halo = exp(-hb * hb) * mend * smoothstep(0.0, 0.3, uIntro);
  vec3 total = L + 0.16 * glow * Lb + 1.16 * G;
  return total * 2.4 * uIntensity * smoothstep(0.0, 0.3, uIntro) * sstep(uIntro * 1.6, uIntro * 1.6 - 0.5, abs(x));
}

vec2 remap(vec2 p, out float r, out float bend) {
  r = min(length(p), 0.9995);
  bend = pow(r, 5.17);
  float k = clamp(uRefraction, 0.0, 1.8);
  float sc = (1.0 - 0.278 * k * (1.0 - bend)) * (1.0 - 0.632 * k * bend) / (1.0 - 0.278 * k);
  return p * sc;
}

void main() {
  vec2 res = uResolution;
  vec2 p = (gl_FragCoord.xy - 0.5 * res) / min(res.x, res.y);
  float level = clamp(uLevel, 0.0, 1.0);
  float appear = smoothstep(0.0, 0.35, uIntro);

  if (uGlass > 0.5) {
    float R = uRadius * mix(0.94, 1.0, uIntro) * (1.0 + 0.03 * uPulse);
    float px = 1.0 / (min(res.x, res.y) * R);
    vec2 pc = p / R;
    float rho = length(pc);
    if (rho > 1.0 + 2.0 * px) {
      float sh = uLight * 0.07 * exp(-sq((rho - 0.985) / 0.07)) * smoothstep(-0.6, 0.4, -pc.y) * appear * uOpacity;
      fragColor = vec4(0.0, 0.0, 0.0, sh);
      return;
    }
    float r;
    float bend;
    vec2 u = remap(pc, r, bend);
    float fp = 0.5 * max(length(dFdx(u)), length(dFdy(u)));
    float halo;
    float skip;
    vec3 L = light(u, fp, bend, level, halo);
    float ca = 0.02 * uDispersion * bend;
    if (ca > 0.0015) {
      L.r = light(u * (1.0 - ca), fp, bend, level, skip).r;
      L.b = light(u * (1.0 + ca), fp, bend, level, skip).b;
    }
    vec3 col = 1.0 - exp(-L);
    vec2 d = pc / max(rho, 1e-6);
    float key = 0.4 * pow(max(0.0, d.x * 0.94 - d.y * 0.34), 6.0) + 0.2 * pow(max(0.0, -d.x * 0.5 + d.y * 0.87), 6.0);
    float ring = exp(-sq((r - 0.985) / 0.011));
    float hzk = 0.25 + 0.7 * pow(max(0.0, -d.x * 0.6 + d.y * 0.8), 2.0) + pow(max(0.0, d.x * 0.8 - d.y * 0.6), 2.0);
    float haze = exp(-sq((1.0 - r) / 0.09)) * hzk * 0.13 * uRim;
    vec3 orb;
    if (uLight > 0.5) {
      float lz = dot(d * r, vec2(-0.55, 0.83));
      vec3 body = mix(vec3(0.885, 0.893, 0.915), vec3(0.972, 0.975, 0.983), 0.5 + 0.5 * lz);
      float fres = smoothstep(0.8, 1.0, r);
      body = mix(body, vec3(0.82, 0.83, 0.86), fres * fres * 0.5);
      orb = lightInk(L, halo, body);
      float spec = exp(-sq((r - 0.955) / 0.03)) * pow(max(0.0, dot(d, vec2(-0.55, 0.83))), 3.0);
      orb = mix(orb, vec3(1.0), clamp(spec * 0.85 * uRim + haze * 0.6, 0.0, 1.0));
      float edge = exp(-sq((1.0 - r) / (0.01 + 1.2 * px)));
      orb *= 1.0 - 0.12 * edge;
    } else {
      orb = vec3(0.04) + col * (1.0 + 0.1 * bend * uRim) + ring * key * uRim * (1.0 + 0.4 * level) + haze * vec3(1.0, 1.02, 1.04);
      orb = grade(clamp(orb, 0.0, 1.0));
      orb = mix(orb, vec3(dot(orb, vec3(0.2126, 0.7152, 0.0722))), uNeutral);
    }
    float inside = clamp((1.0 - rho) / px + 0.5, 0.0, 1.0) * appear;
    vec3 rgb = orb * inside;
    fragColor = vec4(rgb, max(inside * mix(0.92, 1.0, uLight), max(max(rgb.r, rgb.g), rgb.b))) * uOpacity;
  } else {
    float span = 0.5 * res.x / min(res.x, res.y);
    vec2 u = p * (0.78 / span) + vec2(0.0, -0.15);
    float fp = 0.5 * max(length(dFdx(u)), length(dFdy(u)));
    float halo;
    float fade = sstep(0.82, 0.55, abs(u.x));
    vec3 L = light(u, fp, 0.0, level, halo) * fade;
    vec3 col = grade(1.0 - exp(-L)) * appear;
    if (uLight > 0.5) {
      vec3 c = lightInk(L, halo * fade * 0.6, vec3(1.0));
      float a = clamp(1.0 - min(c.r, min(c.g, c.b)), 0.0, 1.0) * appear;
      fragColor = vec4((c - (1.0 - a)) * appear, a) * uOpacity;
    } else {
      fragColor = vec4(col, max(max(col.r, col.g), col.b)) * uOpacity;
    }
  }
}
`;

const hexToRgb = hex => {
  let h = String(hex).replace('#', '').trim();
  if (h.length === 3) h = h.replace(/(.)/g, '$1$1');
  const v = parseInt(h.slice(0, 6), 16);
  if (!isFinite(v)) return [1, 1, 1];
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const smooth = (a, b, x) => {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

const speech = t => {
  const phrase = smooth(-0.8, -0.3, 0.6 * Math.sin(t * 2.7) + 0.5 * Math.sin(t * 1.53 + 1.2));
  const syllable = Math.max(0, Math.sin(t * 17 + 1.6 * Math.sin(t * 5.3)));
  const stress = 0.6 + 0.4 * Math.sin(t * 3.7 + 0.7);
  return phrase * (0.35 + 0.65 * syllable) * (0.25 + stress);
};

// The shader has seven color roles. A shorter palette spans the whole ribbon.
function palette(gl, loc, colors) {
  const rgb = (colors?.length ? colors : defaultColors).slice(0, 7).map(hexToRgb);
  const chroma = Math.max(...rgb.map(c => Math.max(...c) - Math.min(...c)));
  const neutral = 1 - smooth(0.0, 0.18, chroma);
  const values = new Float32Array(7 * 3);
  for (let i = 0; i < 7; i++) {
    const t = i / 6 * (rgb.length - 1);
    const n = Math.floor(t);
    const a = rgb[n];
    const b = rgb[n + 1] ?? a;
    for (let k = 0; k < 3; k++) values[i * 3 + k] = a[k] + (b[k] - a[k]) * (t - n);
  }
  // Supply a light floor for black, which emits no light on its own.
  if (neutral) {
    for (let i = 0; i < values.length; i++) values[i] += (1 - values[i]) * neutral * 0.2;
  }
  gl.uniform1f(loc.uNeutral, neutral);
  gl.uniform3fv(loc.uColors, values);
}

function setup(gl) {
  const program = gl.createProgram();
  if (!program) return null;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
    const shader = gl.createShader(type);
    if (!shader) {
      gl.deleteProgram(program);
      return null;
    }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  gl.useProgram(program);
  const loc = {};
  const size = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < size; i++) {
    const name = gl.getActiveUniform(program, i).name.replace('[0]', '');
    loc[name] = gl.getUniformLocation(program, name);
  }
  return { program, loc };
}

// Reuse the drawing buffer and program across tab switches while the app is visible.
let spare;
function acquire(captureInGlass) {
  if (spare) {
    const surface = spare;
    spare = undefined;
    document.removeEventListener('visibilitychange', releaseHiddenSurface);
    if (!surface.gl.isContextLost()) {
      if (surface.captureInGlass === captureInGlass) return surface;
      dispose(surface);
    }
  }
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', {
    alpha: true, premultipliedAlpha: true, antialias: false, depth: false,
    preserveDrawingBuffer: captureInGlass,
  });
  if (!gl) return null;
  const pipeline = setup(gl);
  if (!pipeline) {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return null;
  }
  return { canvas, gl, pipeline, captureInGlass };
}

function dispose(surface) {
  if (spare === surface) spare = undefined;
  const { gl, pipeline } = surface;
  if (pipeline) gl.deleteProgram(pipeline.program);
  gl.getExtension('WEBGL_lose_context')?.loseContext();
}

function releaseHiddenSurface() {
  if (document.hidden && spare) {
    document.removeEventListener('visibilitychange', releaseHiddenSurface);
    dispose(spare);
  }
}

function release(surface) {
  surface.canvas.remove();
  if (surface.gl.isContextLost()) return;
  if (spare || !surface.pipeline || document.hidden) return dispose(surface);
  spare = surface;
  document.addEventListener('visibilitychange', releaseHiddenSurface);
}

function configure(gl, loc, p) {
  palette(gl, loc, p.colors);
  gl.uniform1i(loc.uCount, clamp(Math.round(p.count), 1, 3));
  gl.uniform1f(loc.uAmplitude, p.amplitude);
  gl.uniform1f(loc.uWaviness, Math.max(0.001, p.waviness));
  gl.uniform1f(loc.uThickness, p.thickness);
  gl.uniform1f(loc.uGlow, p.glow);
  gl.uniform1f(loc.uTaper, Math.max(0.05, p.taper));
  gl.uniform1f(loc.uSpread, p.spread);
  gl.uniform1f(loc.uHueShift, p.hueShift);
  gl.uniform1f(loc.uIntensity, p.intensity);
  gl.uniform1f(loc.uSaturation, p.saturation);
  gl.uniform1f(loc.uScale, Math.max(0.05, p.scale));
  gl.uniform1f(loc.uGlass, p.glass ? 1 : 0);
  gl.uniform1f(loc.uRadius, 0.42 * p.glassSize);
  gl.uniform1f(loc.uRefraction, p.refraction);
  gl.uniform1f(loc.uDispersion, p.dispersion);
  gl.uniform1f(loc.uRim, p.rim);
  gl.uniform1f(loc.uLight, p.lightMode ? 1 : 0);
  gl.uniform1f(loc.uOpacity, p.opacity);
}

export default function Strands({
  colors = defaultColors, count = 3, speed = 1, amplitude = 1, waviness = 1,
  thickness = 1, glow = 1, taper = 1, spread = 1, hueShift = 0, intensity = 1,
  saturation = 1, opacity = 1, scale = 1, glass = true, refraction = 1,
  dispersion = 1, glassSize = 1, rim = 1, energy = 0.65, listening = false,
  level, interactive = true, clickPulse = true, intro = true, lightMode = false,
  maxDevicePixelRatio = 2, captureInGlass = false, className = '', style, fallback = null,
}) {
  const containerRef = useRef(null);
  const propsRef = useRef(null);
  const refresh = useRef(null);
  const [failed, setFailed] = useState(false);

  useLayoutEffect(() => {
    propsRef.current = {
      colors, count, speed, amplitude, waviness, thickness, glow, taper, spread, hueShift,
      intensity, saturation, opacity, scale, glass, refraction, dispersion, glassSize, rim,
      energy, listening, level, interactive, clickPulse, intro, lightMode, maxDevicePixelRatio,
    };
    refresh.current?.();
  }, [colors, count, speed, amplitude, waviness, thickness, glow, taper, spread, hueShift,
    intensity, saturation, opacity, scale, glass, refraction, dispersion, glassSize, rim,
    energy, listening, level, interactive, clickPulse, intro, lightMode, maxDevicePixelRatio]);

  useEffect(() => {
    const container = containerRef.current;
    const surface = acquire(captureInGlass);
    if (!surface) {
      setFailed(true);
      return;
    }
    const { canvas, gl } = surface;
    container.appendChild(canvas);
    setFailed(false);
    const query = matchMedia('(prefers-reduced-motion: reduce)');
    let visible = typeof IntersectionObserver === 'undefined';
    let raf = 0;
    let last = 0;
    let start = -1;
    let active = 0;
    let pace = 0;
    let clock = 0;
    let speechTime = 0;
    let burst = 0;
    let pulse = 0;
    let velocity = 0;
    let hover = 0;
    let targetHover = 0;
    let leanX = 0;
    let leanY = 0;
    let targetX = 0;
    let targetY = 0;
    let applied;

    function frame(now) {
      raf = 0;
      const p = propsRef.current;
      const { loc } = surface.pipeline;
      if (p !== applied) {
        configure(gl, loc, p);
        applied = p;
      }
      const dt = last ? clamp((now - last) / 1000, 0, 0.05) : 0;
      last = now;
      if (start < 0) start = now;
      const reduced = query.matches;
      const introProgress = p.intro && !reduced ? clamp((now - start) / 1400, 0, 1) : 1;
      const appear = 1 - Math.pow(1 - introProgress, 3);

      if (reduced) {
        hover = leanX = leanY = pulse = velocity = burst = 0;
      } else {
        hover += (targetHover - hover) * (1 - Math.exp(-dt / (targetHover > hover ? 0.25 : 0.6)));
        leanX += (targetX - leanX) * (1 - Math.exp(-dt / 0.35));
        leanY += (targetY - leanY) * (1 - Math.exp(-dt / 0.35));
        velocity += (-170 * pulse - 14 * velocity) * dt;
        pulse += velocity * dt;
        burst *= Math.exp(-dt / 0.45);
        if (p.listening) speechTime += dt;
      }
      const voice = typeof p.level === 'number' ? clamp(p.level, 0, 1) :
        p.listening && !reduced ? speech(speechTime) : 0;
      const target = Math.min(1.2, Math.max(clamp(p.energy, 0, 1), voice) + hover * 0.18 + burst);
      active = reduced ? target : active + (target - active) * (1 - Math.exp(-dt / (target > active ? 0.12 : 0.4)));
      pace += (Math.min(1, active) - pace) * (1 - Math.exp(-dt / 0.8));
      if (!reduced) clock += dt * p.speed * (0.6 + 1.6 * pace);

      const sway = 0.75 + 0.45 * pace;
      gl.uniform3f(
        loc.uMotion,
        (0.26 * Math.sin(0.53 * clock) + 0.1 * Math.sin(1.19 * clock + 1.3)) * sway,
        1 + (0.06 * Math.sin(0.71 * clock) + 0.035 * Math.sin(1.37 * clock + 0.4)) * sway,
        0.06 * Math.sin(0.41 * clock + 2) * sway
      );
      gl.uniform1f(loc.uLevel, clamp(active, 0, 1));
      gl.uniform2f(loc.uLean, leanX, leanY);
      gl.uniform1f(loc.uIntro, appear);
      gl.uniform1f(loc.uPulse, pulse);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (!reduced) raf = requestSceneFrame(frame);
    }

    function sync() {
      if (!visible || document.hidden || !surface.pipeline) {
        cancelSceneFrame(raf);
        raf = last = 0;
      } else if (!raf) {
        raf = requestSceneFrame(frame);
      }
    }

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, Math.max(0.5, propsRef.current.maxDevicePixelRatio));
      const w = Math.max(1, Math.round(container.clientWidth * dpr));
      const h = Math.max(1, Math.round(container.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      if (surface.pipeline) {
        gl.viewport(0, 0, w, h);
        gl.uniform2f(surface.pipeline.loc.uResolution, w, h);
      }
      sync();
    }

    function onMove(event) {
      if (!propsRef.current.interactive || query.matches) return;
      const r = container.getBoundingClientRect();
      const m = (Math.min(r.width, r.height) || 1) / 2;
      const x = (event.clientX - r.left - r.width / 2) / m;
      const y = (event.clientY - r.top - r.height / 2) / m;
      targetHover = clamp(1.6 - Math.hypot(x, y), 0, 1);
      targetX = clamp(x, -1.2, 1.2) * 0.8;
      targetY = clamp(-y, -1.2, 1.2) * 0.8;
    }

    function onLeave() {
      targetHover = targetX = targetY = 0;
    }

    function onDown() {
      if (!propsRef.current.clickPulse || query.matches) return;
      velocity += 5;
      burst = Math.min(1.2, burst + 0.9);
    }

    function onLost(event) {
      event.preventDefault();
      surface.pipeline = null;
      canvas.hidden = true;
      setFailed(true);
      sync();
    }

    function onRestored() {
      surface.pipeline = setup(gl);
      if (!surface.pipeline) return;
      applied = undefined;
      canvas.hidden = false;
      setFailed(false);
      resize();
    }

    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    container.addEventListener('pointermove', onMove);
    container.addEventListener('pointerleave', onLeave);
    container.addEventListener('pointerdown', onDown);
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    let intersection;
    if (!visible) {
      intersection = new IntersectionObserver(entries => {
        visible = entries[entries.length - 1].isIntersecting;
        sync();
      });
      intersection.observe(container);
    }
    document.addEventListener('visibilitychange', sync);
    query.addEventListener('change', sync);
    refresh.current = resize;
    resize();

    return () => {
      refresh.current = null;
      cancelSceneFrame(raf);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      container.removeEventListener('pointermove', onMove);
      container.removeEventListener('pointerleave', onLeave);
      container.removeEventListener('pointerdown', onDown);
      document.removeEventListener('visibilitychange', sync);
      query.removeEventListener('change', sync);
      observer.disconnect();
      intersection?.takeRecords();
      intersection?.disconnect();
      release(surface);
    };
  }, [captureInGlass]);

  return (
    <div ref={containerRef} className={`strands-container ${className}`.trim()} style={style}
      aria-hidden="true" data-glass-skip={captureInGlass ? undefined : ""}>
      {failed && fallback}
    </div>
  );
}
