'use client';

// React Bits WarpText (JS + CSS), adapted for single-line app titles.
// See THIRD_PARTY_NOTICES.txt for the original component's license.
import { useLayoutEffect, useRef } from 'react';
import { Renderer, Program, Mesh, Triangle, Texture } from 'ogl';
import './WarpText.css';

const INTRO_MS = 920;
const RIPPLE_LIFE = 1.6;
const smooth = value => value * value * (3 - 2 * value);

const vertex = `#version 300 es
in vec2 position;
in vec2 uv;
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

const fragment = `#version 300 es
precision highp float;

uniform sampler2D uTextTexture;
uniform vec2 uResolution;
uniform vec2 uPointer;
uniform float uPointerActive;
uniform float uTime;
uniform float uWarpStrength;
uniform float uWarpScale;
uniform float uSpeed;
uniform float uPointerInfluence;
uniform float uPointerStrength;
uniform float uRefraction;
uniform float uChromatic;
uniform float uRipple;
uniform float uMotion;
uniform float uLens;
uniform float uIntro;
uniform float uReveal;
uniform float uBackdrop;
uniform vec4 uClicks[4];

in vec2 vUv;
out vec4 fragColor;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);

  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));

  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float value = 0.0;
  float amplitude = 0.5;
  for (int i = 0; i < 4; i++) {
    value += amplitude * noise(p);
    p *= 2.02;
    amplitude *= 0.5;
  }
  return value;
}

vec4 sampleText(vec2 uv) {
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    return vec4(0.0);
  }
  return texture(uTextTexture, uv);
}

void main() {
  vec2 uv = vUv;
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  float time = uTime * uSpeed;
  float scale = max(uWarpScale, 0.001);

  vec2 drift = vec2(time * 0.055, -time * 0.045);
  float n1 = fbm(uv * scale * 3.1 + drift);
  float n2 = fbm((uv + 19.17) * scale * 3.4 - drift.yx);
  vec2 ambient = (vec2(n1, n2) - 0.5) * (uWarpStrength * 0.045 * uMotion + uIntro * 0.18);

  vec2 pointerDelta = uv - uPointer;
  vec2 aspectDelta = vec2(pointerDelta.x * aspect, pointerDelta.y);
  float dist = length(aspectDelta);
  float radius = max(uPointerInfluence, 0.001);
  float t = clamp(dist / radius, 0.0, 1.0);
  float lens = smoothstep(radius, 0.0, dist) * uPointerActive;
  float bulge = t * (1.0 - t) * (1.0 - t) * 6.75 * uPointerActive;
  vec2 dir = dist > 0.0001 ? vec2(aspectDelta.x / aspect, aspectDelta.y) / dist : vec2(0.0);

  float rippleWave = sin(dist * 28.0 - time * 4.2) * 0.5 + 0.5;
  float rippleRing = (rippleWave - 0.5) * uRipple;
  vec2 pointerWarp = dir * rippleRing * bulge * uPointerStrength * 0.016;

  if (uLens > 1.5) {
    float twist = (1.0 - t) * (1.0 - t) * uPointerActive * uPointerStrength * 2.4;
    float s = sin(twist);
    float c = cos(twist);
    vec2 turned = vec2(aspectDelta.x * c - aspectDelta.y * s, aspectDelta.x * s + aspectDelta.y * c);
    pointerWarp += vec2(turned.x / aspect, turned.y) - pointerDelta;
  } else {
    float side = uLens > 0.5 ? -1.0 : 1.0;
    pointerWarp -= dir * side * bulge * uPointerStrength * 0.045;
  }

  vec2 shock = vec2(0.0);
  float shockLight = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 click = uClicks[i];
    if (click.w <= 0.0) continue;
    vec2 clickDelta = uv - click.xy;
    vec2 clickAspect = vec2(clickDelta.x * aspect, clickDelta.y);
    float clickDist = length(clickAspect);
    float age = click.z;
    float offset = (clickDist - age * 0.9) / (0.06 + age * 0.06);
    float fade = 1.0 - smoothstep(0.0, 1.6, age);
    float energy = exp(-offset * offset) * fade * smoothstep(0.0, 0.08, age) * click.w;
    vec2 clickDir = clickDist > 0.0001 ? vec2(clickAspect.x / aspect, clickAspect.y) / clickDist : vec2(0.0);
    shock -= clickDir * offset * energy * 0.09;
    shockLight += energy;
  }

  vec2 bend = pointerWarp + shock;
  vec2 rest = uv + ambient;
  vec2 splitDir = ambient + bend;
  float splitLen = length(splitDir);
  splitDir = splitLen > 0.00001 ? splitDir / splitLen : vec2(0.7071, 0.7071);
  vec2 split = splitDir * uRefraction * 0.16 * (0.35 + lens * 1.65 + uIntro * 3.0);
  float dispersion = uChromatic * 0.5;

  vec3 ink = vec3(0.0);
  vec3 cover = vec3(0.0);
  vec3 weight = vec3(0.0);
  for (int i = 0; i < 7; i++) {
    float k = 1.0 - float(i) / 3.0;
    vec4 tap = sampleText(rest + bend * (1.0 + dispersion * k) + split * k);
    vec3 band = vec3(max(k, 0.0), 1.0 - abs(k), max(-k, 0.0));
    ink += tap.rgb * band;
    cover += tap.a * band;
    weight += band;
  }
  ink /= weight;
  cover /= weight;
  float a = max(max(cover.r, cover.g), cover.b);
  vec3 color = ink + (a - cover) * uBackdrop;
  color = min(color + (lens + shockLight * 0.5) * cover.g * 0.055, vec3(a));
  fragColor = vec4(color, a) * uReveal;
}
`;

// The shell shows a single page at a time. Move one canvas with its compiled
// program between titles instead of creating a new WebGL context on every tap.
let shared;
const createSurface = () => {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const options = { alpha: true, premultipliedAlpha: true, depth: false, antialias: false };
  if (!canvas.getContext('webgl2', options)) return null;
  const renderer = new Renderer({ canvas, width: 1, height: 1, ...options });
  const gl = renderer.gl;
  const texture = new Texture(gl, {
    generateMipmaps: false,
    premultiplyAlpha: true,
    minFilter: gl.LINEAR,
    magFilter: gl.LINEAR
  });
  const uniforms = {
    uTextTexture: { value: texture },
    uResolution: { value: new Float32Array(2) },
    uPointer: { value: new Float32Array([0.5, 0.5]) },
    uPointerActive: { value: 0 },
    uTime: { value: 0 },
    uWarpStrength: { value: 0.08 },
    uWarpScale: { value: 1.7 },
    uSpeed: { value: 0.55 },
    uPointerInfluence: { value: 0.42 },
    uPointerStrength: { value: 0.38 },
    uRefraction: { value: 0.025 },
    uChromatic: { value: 0.35 },
    uRipple: { value: 1 },
    uMotion: { value: 1 },
    uLens: { value: 0 },
    uIntro: { value: 1 },
    uReveal: { value: 0 },
    uBackdrop: { value: 1 },
    uClicks: { value: Array.from({ length: 4 }, () => [0, 0, 0, 0]) }
  };
  const program = new Program(gl, {
    vertex, fragment, uniforms, transparent: true, depthTest: false, depthWrite: false
  });
  if (!gl.getProgramParameter(program.program, gl.LINK_STATUS)) return null;
  const mesh = new Mesh(gl, { geometry: new Triangle(gl), program });
  const image = document.createElement('canvas');
  const ctx = image.getContext('2d');
  if (!ctx) return null;

  // Use the heading's layout and actual baseline for both Latin and CJK.
  // The extra pixels belong only to the overlaid texture, never to the header.
  function rasterize(label, text) {
    const rect = label.getBoundingClientRect();
    const style = getComputedStyle(label);
    uniforms.uBackdrop.value = document.documentElement.classList.contains('dark') ? 0 : 1;
    const pad = 10;
    const width = rect.width + 2 * pad;
    const height = rect.height + 2 * pad;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const baseline = label.lastElementChild.getBoundingClientRect().top - rect.top;
    const pixelsWide = Math.max(1, Math.floor(width * dpr));
    const pixelsHigh = Math.max(1, Math.floor(height * dpr));
    // Keep the default framebuffer between pages. Resizing it for every title
    // synchronizes the Android GPU even when the previous title was the same size.
    if (canvas.width < pixelsWide) canvas.width = pixelsWide;
    if (canvas.height < pixelsHigh) canvas.height = pixelsHigh;
    canvas.style.width = (canvas.width * width / pixelsWide) + 'px';
    canvas.style.height = (canvas.height * height / pixelsHigh) + 'px';
    gl.viewport(0, canvas.height - pixelsHigh, pixelsWide, pixelsHigh);
    canvas.style.left = canvas.style.top = -pad + 'px';
    if (image.width !== pixelsWide) image.width = pixelsWide;
    if (image.height !== pixelsHigh) image.height = pixelsHigh;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pixelsWide, pixelsHigh);
    ctx.fillStyle = style.color;
    ctx.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
    ctx.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
    // Android WebView can resolve different Latin font metrics in canvas and
    // the DOM. Match the measured line width, keeping the left edge fixed.
    const measured = ctx.measureText(text).width;
    const scaleX = measured > 0 ? rect.width / measured : 1;
    ctx.setTransform(dpr * scaleX, 0, 0, dpr, dpr * pad, dpr * pad);
    ctx.fillText(text, 0, baseline);
    texture.image = image;
    texture.needsUpdate = true;
    uniforms.uResolution.value.set([image.width, image.height]);
  }

  function draw() {
    gl.clear(gl.COLOR_BUFFER_BIT);
    mesh.draw();
  }
  return { canvas, uniforms, rasterize, draw };
};

export default function WarpText({ text }) {
  const containerRef = useRef(null);
  useLayoutEffect(() => {
    const container = containerRef.current;
    const label = container.firstElementChild;
    // The shader draws one baseline. Keep wrapped titles in the DOM.
    const wrapped = () => label.clientHeight > parseFloat(getComputedStyle(label).lineHeight) + 1;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (reduced.matches) return;

    try {
      if (shared === undefined) shared = createSurface();
    } catch {
      shared = null;
    }
    if (!shared) {
      container.dataset.fallback = '';
      return () => { delete container.dataset.fallback; };
    }

    const { canvas, uniforms, rasterize, draw } = shared;
    const clicks = uniforms.uClicks.value;
    const clickedAt = new Float64Array(clicks.length);
    let slot = 0;
    let raf = 0;
    let start = 0;
    let lost = false;
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      for (const click of clicks) click[3] = 0;
      label.style.removeProperty('opacity');
      canvas.remove();
    };

    // Sweep the glass lens once. Hand the last frames back to native text
    // so static titles stay crisp and no idle animation loop is needed.
    let dirty = false;
    function frame(now) {
      if (dirty || uniforms.uBackdrop.value !== (document.documentElement.classList.contains('dark') ? 0 : 1)) {
        dirty = false;
        if (wrapped()) return stop();
        rasterize(label, text);
      }
      const elapsed = Math.max(0, now - start);
      const progress = Math.min(1, elapsed / INTRO_MS);
      let rippling = false;
      for (let i = 0; i < clicks.length; i++) {
        const click = clicks[i];
        if (!click[3]) continue;
        click[2] = Math.max(0, now - clickedAt[i]) / 1000;
        if (click[2] >= RIPPLE_LIFE) click[3] = 0;
        else rippling = true;
      }
      if (progress === 1 && !rippling) return stop();
      const settle = 1 - progress;
      const handoff = rippling ? 0 : smooth(Math.max(0, (progress - 0.8) * 5));
      uniforms.uPointer.value[0] = 0.1 + 0.8 * smooth(progress);
      uniforms.uPointerActive.value = Math.sin(progress * Math.PI);
      uniforms.uTime.value = elapsed / 1000;
      uniforms.uIntro.value = settle * settle;
      uniforms.uReveal.value = (0.32 + 0.68 * smooth(Math.min(1, progress / 0.4))) * (1 - handoff);
      uniforms.uMotion.value = rippling ? 1 : settle;
      uniforms.uRefraction.value = 0.025 * (rippling ? 1 : settle);
      draw();
      label.style.opacity = String(handoff);
      raf = requestAnimationFrame(frame);
    }

    function play(event) {
      if (lost || document.hidden || reduced.matches || wrapped()) return;
      const now = performance.now();
      if (!raf) {
        rasterize(label, text);
        container.appendChild(canvas);
        start = event ? now - INTRO_MS : now;
      }
      if (event) {
        const rect = canvas.getBoundingClientRect();
        const click = clicks[slot];
        clickedAt[slot] = now;
        slot = (slot + 1) % clicks.length;
        // Only the top-left viewport contains this title.
        const [width, height] = uniforms.uResolution.value;
        click[0] = (event.clientX - rect.left) / rect.width * canvas.width / width;
        click[1] = 1 - (event.clientY - rect.top) / rect.height * canvas.height / height;
        click[2] = 0;
        click[3] = 1;
      }
      if (!raf) frame(now);
    }

    const onLost = () => {
      lost = true;
      shared = undefined;
      stop();
    };
    // A local font can finish decoding while the entrance animation is playing.
    const typography = new MutationObserver(() => { dirty = !!raf; });
    typography.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
    window.addEventListener('resize', stop);
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('glass-capture', draw);
    document.addEventListener('visibilitychange', stop);
    reduced.addEventListener('change', stop);
    container.addEventListener('click', play);
    play();
    return () => {
      typography.disconnect();
      window.removeEventListener('resize', stop);
      container.removeEventListener('click', play);
      document.removeEventListener('visibilitychange', stop);
      reduced.removeEventListener('change', stop);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('glass-capture', draw);
      stop();
    };
  }, [text]);

  return (
    <span ref={containerRef} className="warp-text" data-glass-skip="lens">
      <span className="warp-text__label">{text}<span aria-hidden="true" className="warp-text__baseline" /></span>
    </span>
  );
}
