import { useEffect, useRef, useState } from 'react';

interface LoaderOverlayProps {
  progress: number;
  status: string;
  hidden: boolean;
}

const VERT_SHADER = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

// Unified WebGL shader:
// Phase 0 (uWakeMix = 0): Atmospheric domain-warped silk & drifting light motes loading shader
// Phase 1 (uWakeMix -> 1): First-person game POV organic curved eyelids parting with warm morning crease bleed
const FRAG_SHADER = `
precision highp float;
varying vec2 vUv;

uniform float uTime;
uniform float uProgress;
uniform float uWakeMix;
uniform float uEyeOpen;
uniform vec2 uResolution;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = rot * p * 2.02 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = vUv;
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

  // --- Loading Phase: Flowing obsidian-slate & warm champagne daylight silk shader ---
  float t = uTime * 0.28;
  vec2 q = vec2(fbm(p * 1.65 + vec2(t, -t * 0.6)), fbm(p * 1.65 + vec2(-t * 0.7, t * 0.8) + 4.2));
  float f = fbm(p * 2.15 + 1.85 * q + vec2(0.0, t * 0.45));

  // Subtle horizon dawn glow that expands as loading progress approaches 100%
  float radial = length(p * vec2(0.85, 1.25));
  float horizonGlow = exp(-radial * (2.6 - 0.85 * uProgress)) * (0.35 + 0.45 * uProgress);
  float silkBand = smoothstep(0.28, 0.82, f);

  vec3 colObsidian = vec3(0.055, 0.052, 0.068);
  vec3 colSlate    = vec3(0.145, 0.135, 0.175);
  vec3 colWarmSilk = vec3(0.76, 0.66, 0.58);
  vec3 colDawn     = vec3(0.95, 0.86, 0.76);

  vec3 loadColor = mix(colObsidian, colSlate, silkBand);
  loadColor += colWarmSilk * pow(max(0.0, f * 1.12 - 0.35), 2.4) * 0.55;
  loadColor += colDawn * horizonGlow * 0.45;

  // Fine drifting atmospheric dust motes
  vec2 moteGrid = p * 14.0 + vec2(uTime * 0.08, -uTime * 0.18);
  vec2 id = floor(moteGrid);
  vec2 gv = fract(moteGrid) - 0.5;
  float h = hash(id);
  vec2 offset = vec2(sin(uTime * 0.6 + h * 6.28), cos(uTime * 0.5 + h * 12.56)) * 0.28;
  float mote = smoothstep(0.055, 0.008, length(gv - offset)) * step(0.82, h);
  loadColor += colDawn * mote * 0.32 * (1.0 - smoothstep(0.45, 1.05, radial));

  // Soft vignette on loading backdrop
  loadColor *= 1.0 - smoothstep(0.55, 1.35, radial) * 0.48;

  // --- Wake-Up Phase: First-person POV curved eyelids opening & blinking ---
  // Centered screen coords in [-1, 1]
  vec2 e = uv * 2.0 - 1.0;

  // Almond-shaped curved upper & lower eyelids (slightly arched in the center, narrower at outer corners)
  float cornerCurve = 1.0 - 0.26 * e.x * e.x;
  float upperLid = max(0.0, uEyeOpen * 0.92 * cornerCurve);
  float lowerLid = max(0.0, uEyeOpen * 0.86 * (1.0 - 0.20 * e.x * e.x));

  // Soft organic feathering: heavy dreamy lash blur when barely open, sharp clear when wide open
  float feather = mix(0.22, 0.09, clamp(uEyeOpen, 0.0, 1.0));
  float openTop = 1.0 - smoothstep(upperLid - feather, upperLid + feather * 0.7, e.y);
  float openBot = 1.0 - smoothstep(lowerLid - feather, lowerLid + feather * 0.7, -e.y);
  float aperture = openTop * openBot;

  // Peripheral eye-socket vignette that fades out completely as uEyeOpen > 1.0
  float cornerVig = smoothstep(0.72, 1.55, length(e * vec2(0.82, 1.05))) * (1.0 - smoothstep(0.85, 1.45, uEyeOpen));
  float lidMask = clamp(1.0 - aperture + cornerVig * 0.55, 0.0, 1.0);

  // Subtle warm morning sunlight diffusing through closed eyelids near the seam
  float creaseDist = abs(e.y);
  float seamGlow = exp(-creaseDist * 7.5) * (1.0 - clamp(uEyeOpen * 2.2, 0.0, 1.0)) * 0.22;
  vec3 eyelidColor = vec3(0.022, 0.018, 0.024) + vec3(0.52, 0.32, 0.24) * seamGlow;

  // Blend smoothly from the WebGL loading shader (alpha = 1) into the transparent-aperture eyelid shader
  vec3 finalColor = mix(loadColor, eyelidColor, uWakeMix);
  float finalAlpha = mix(1.0, lidMask, uWakeMix);

  // Fade out completely once eyelids are swept wide open past viewport bounds
  finalAlpha *= 1.0 - smoothstep(1.22, 1.52, uEyeOpen);

  gl_FragColor = vec4(finalColor, clamp(finalAlpha, 0.0, 1.0));
}
`;

// Realistic 3-blink game POV wake-up curve returning { wakeMix, eyeOpen, blurPx }
function evalWakeUpBlink(elapsedSec: number): {
  wakeMix: number;
  eyeOpen: number;
  blurPx: number;
  finished: boolean;
} {
  const easeOutCubic = (x: number) => 1 - Math.pow(1 - x, 3);
  const easeInOutSine = (x: number) => -(Math.cos(Math.PI * x) - 1) * 0.5;
  const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

  // 0.00 -> 0.30s: dissolve loading shader cleanly into closed dark eyelids
  const wakeMix = easeInOutSine(clamp01(elapsedSec / 0.3));

  let eyeOpen = 0;
  let blurPx = 12;

  if (elapsedSec < 0.32) {
    eyeOpen = 0.0;
    blurPx = 12;
  } else if (elapsedSec < 0.88) {
    // 1st groggy half-open peek
    const k = easeOutCubic((elapsedSec - 0.32) / 0.56);
    eyeOpen = 0.44 * k;
    blurPx = 12 - 3.5 * k;
  } else if (elapsedSec < 1.16) {
    // Heavy drowsy blink shut
    const k = easeInOutSine((elapsedSec - 0.88) / 0.28);
    eyeOpen = 0.44 * (1 - k) + 0.03 * k;
    blurPx = 8.5;
  } else if (elapsedSec < 1.70) {
    // 2nd wider awakening open as focus sharpens
    const k = easeOutCubic((elapsedSec - 1.16) / 0.54);
    eyeOpen = 0.03 + 0.78 * k;
    blurPx = 8.5 * (1 - k) + 2.2 * k;
  } else if (elapsedSec < 1.92) {
    // Quick crisp clearing blink shut
    const k = easeInOutSine((elapsedSec - 1.70) / 0.22);
    eyeOpen = 0.81 * (1 - k) + 0.12 * k;
    blurPx = 2.2;
  } else {
    // Final wide open into crystal-clear room view
    const k = easeOutCubic(clamp01((elapsedSec - 1.92) / 0.65));
    eyeOpen = 0.12 + 1.48 * k;
    blurPx = 2.2 * (1 - k);
  }

  return {
    wakeMix,
    eyeOpen,
    blurPx,
    finished: elapsedSec >= 2.62,
  };
}

export function LoaderOverlay({ progress, status, hidden }: LoaderOverlayProps) {
  const clamped = Math.max(4, Math.min(100, progress));
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const progressRef = useRef(clamped / 100);
  const hiddenRef = useRef(hidden);
  const wakeStartRef = useRef<number | null>(null);
  const [unmounted, setUnmounted] = useState(false);
  const [blurPx, setBlurPx] = useState(0);
  const [uiFaded, setUiFaded] = useState(false);

  progressRef.current = clamped / 100;

  useEffect(() => {
    hiddenRef.current = hidden;
    if (hidden && wakeStartRef.current === null) {
      wakeStartRef.current = performance.now() * 0.001;
      setUiFaded(true);
    }
  }, [hidden]);

  useEffect(() => {
    if (unmounted) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const gl = canvas.getContext('webgl', {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      powerPreference: 'high-performance',
    });

    if (!gl) {
      // Fallback when WebGL context unavailable
      if (hiddenRef.current) {
        const timer = window.setTimeout(() => setUnmounted(true), 450);
        return () => window.clearTimeout(timer);
      }
      return;
    }

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };

    const vs = compile(gl.VERTEX_SHADER, VERT_SHADER);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG_SHADER);
    if (!vs || !fs) return;

    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    );

    const aPos = gl.getAttribLocation(prog, 'aPos');
    const uTime = gl.getUniformLocation(prog, 'uTime');
    const uProgress = gl.getUniformLocation(prog, 'uProgress');
    const uWakeMix = gl.getUniformLocation(prog, 'uWakeMix');
    const uEyeOpen = gl.getUniformLocation(prog, 'uEyeOpen');
    const uResolution = gl.getUniformLocation(prog, 'uResolution');

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = Math.max(1, Math.floor(window.innerWidth * dpr));
      const h = Math.max(1, Math.floor(window.innerHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
    };
    resize();
    window.addEventListener('resize', resize);

    let rafId = 0;
    let smoothProgress = progressRef.current;
    let lastBlur = -1;
    const t0 = performance.now() * 0.001;

    const render = () => {
      const now = performance.now() * 0.001;
      const elapsed = now - t0;
      smoothProgress += (progressRef.current - smoothProgress) * 0.1;

      let wakeMix = 0.0;
      let eyeOpen = 0.0;

      if (wakeStartRef.current !== null) {
        const wakeElapsed = now - wakeStartRef.current;
        if (prefersReduced) {
          wakeMix = 1.0;
          eyeOpen = 0.2 + Math.min(1.0, wakeElapsed / 0.35) * 1.4;
          if (wakeElapsed >= 0.4) {
            setBlurPx(0);
            setUnmounted(true);
            return;
          }
        } else {
          const state = evalWakeUpBlink(wakeElapsed);
          wakeMix = state.wakeMix;
          eyeOpen = state.eyeOpen;
          const roundedBlur = Math.round(state.blurPx * 4) / 4;
          if (roundedBlur !== lastBlur) {
            lastBlur = roundedBlur;
            setBlurPx(roundedBlur);
          }
          if (state.finished) {
            setBlurPx(0);
            setUnmounted(true);
            return;
          }
        }
      }

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

      gl.uniform1f(uTime, elapsed);
      gl.uniform1f(uProgress, smoothProgress);
      gl.uniform1f(uWakeMix, wakeMix);
      gl.uniform1f(uEyeOpen, eyeOpen);
      gl.uniform2f(uResolution, canvas.width, canvas.height);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, [unmounted]);

  if (unmounted) return null;

  return (
    <div
      id="loader"
      aria-live="polite"
      className={`fixed inset-0 z-50 ${hidden ? 'pointer-events-none' : 'pointer-events-auto'}`}
      style={{
        backdropFilter: blurPx > 0.1 ? `blur(${blurPx}px)` : undefined,
        WebkitBackdropFilter: blurPx > 0.1 ? `blur(${blurPx}px)` : undefined,
      }}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />

      <div
        className={`pointer-events-none absolute inset-x-0 bottom-12 flex flex-col items-center gap-3 px-6 transition-opacity duration-300 ${
          uiFaded ? 'opacity-0' : 'opacity-100'
        }`}
      >
        <div className="flex w-[240px] items-baseline justify-between text-[12px] tracking-[0.04em] text-[#e9e1d8]/85">
          <span>{status}</span>
          <span className="font-mono tabular-nums text-[#f4ede4]">{Math.round(clamped)}%</span>
        </div>

        <div className="h-[1.5px] w-[240px] overflow-hidden bg-[#f4ede4]/18">
          <div
            className="h-full bg-[#efe4d4] transition-[width] duration-300 ease-out"
            style={{ width: `${clamped}%` }}
          />
        </div>
      </div>
    </div>
  );
}
