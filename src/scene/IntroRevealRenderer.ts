import { acquireWebGLContext } from './webglBackend';
import { getRevealPresetById } from './revealPresets';

const VERTEX_SHADER = `#version 300 es
in vec2 aPosition;
out vec2 vUv;

void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

export type IntroRevealRenderer = {
  isSoftwareGl: boolean;
  getAspect: () => number;
  getMouse: () => { x: number; y: number };
  draw: (progress: number, time: number, mouseX?: number, mouseY?: number) => void;
  afterDraw: (cb: () => void) => void;
  resize: () => void;
  dispose: () => void;
};

export interface IntroRevealRendererOptions {
  presetId?: number;
  transparentBg?: boolean;
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Unable to create intro reveal shader.');

  gl.shaderSource(shader, source);
  gl.compileShader(shader);

  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(message || 'Unable to compile intro reveal shader.');
  }

  return shader;
}

/**
 * Custom WebGL 2 Intro Reveal Renderer powered by `src/scene/revealPresets.ts`
 * (Preset #1: 2D Cel-Shaded Wax-Sealed Envelope Slide-In & Polaroid Frame Rise).
 *
 * Uses premultiplied alpha output with `uTransparentBg = 1.0` in live overlay mode
 * so `#loading-ui` (radial sunlit-blush background + `<LoaderDoodles />`) remains
 * visible behind the sliding envelope while the Polaroid window reveals `#canvas-container`.
 */
export function createIntroRevealRenderer(
  canvas: HTMLCanvasElement,
  options: IntroRevealRendererOptions = {},
): IntroRevealRenderer {
  const preset = getRevealPresetById(options.presetId ?? 1);
  const transparentBg = options.transparentBg ?? true;

  const acquired = acquireWebGLContext(
    canvas,
    {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
    },
    { requireWebGL2: true },
  );
  if (!acquired || !acquired.isWebGL2) {
    throw new Error('WebGL 2 is unavailable.');
  }
  const gl = acquired.gl as WebGL2RenderingContext;
  const isSoftwareGl = acquired.isSoftwareGl;

  const vertexShader = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, preset.quadFs);
  const program = gl.createProgram();
  if (!program) throw new Error('Unable to create intro reveal program.');

  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(
      gl.getProgramInfoLog(program) || 'Unable to link intro reveal program.',
    );
  }
  gl.useProgram(program);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  );
  const position = gl.getAttribLocation(program, 'aPosition');
  if (position >= 0) {
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  }

  // Uniforms are looked up optionally so driver-optimized-out declarations (e.g. uTime) never throw
  const uProgress = gl.getUniformLocation(program, 'uProgress');
  const uTime = gl.getUniformLocation(program, 'uTime');
  const uAspect = gl.getUniformLocation(program, 'uAspect');
  const uMouse = gl.getUniformLocation(program, 'uMouse');
  const uTransparentBg = gl.getUniformLocation(program, 'uTransparentBg');

  let disposed = false;
  let currentAspect =
    Math.max(window.innerWidth, 1) / Math.max(window.innerHeight, 1);
  let mouseX = 0.5;
  let mouseY = 0.5;

  gl.disable(gl.BLEND);
  gl.disable(gl.DEPTH_TEST);
  gl.clearColor(0, 0, 0, 0);
  if (uMouse !== null) gl.uniform2f(uMouse, mouseX, mouseY);
  if (uTransparentBg !== null) {
    gl.uniform1f(uTransparentBg, transparentBg ? 1.0 : 0.0);
  }

  const handleMouseMove = (event: MouseEvent) => {
    if (disposed) return;
    mouseX = event.clientX / Math.max(window.innerWidth, 1);
    mouseY = 1.0 - event.clientY / Math.max(window.innerHeight, 1);
  };
  window.addEventListener('mousemove', handleMouseMove, { passive: true });

  let pendingSyncTimer = 0;
  let pendingSync: WebGLSync | null = null;

  const resize = () => {
    if (disposed || gl.isContextLost()) return;
    const dpr = isSoftwareGl ? 0.5 : Math.min(window.devicePixelRatio || 1, 2);
    const cssWidth = canvas.clientWidth || window.innerWidth;
    const cssHeight = canvas.clientHeight || window.innerHeight;
    const width = Math.max(1, Math.round(cssWidth * dpr));
    const height = Math.max(1, Math.round(cssHeight * dpr));
    currentAspect = width / Math.max(height, 1);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.useProgram(program);
    if (uAspect !== null) gl.uniform1f(uAspect, currentAspect);
  };

  const afterDraw = (cb: () => void) => {
    if (disposed || gl.isContextLost()) return;
    if (!isSoftwareGl || typeof gl.fenceSync !== 'function') {
      cb();
      return;
    }
    if (pendingSyncTimer) {
      window.clearTimeout(pendingSyncTimer);
      pendingSyncTimer = 0;
    }
    if (pendingSync) {
      gl.deleteSync(pendingSync);
      pendingSync = null;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    pendingSync = sync;
    gl.flush();
    const poll = () => {
      pendingSyncTimer = 0;
      if (disposed || gl.isContextLost()) {
        if (pendingSync) {
          gl.deleteSync(pendingSync);
          pendingSync = null;
        }
        return;
      }
      const status = sync
        ? gl.getSyncParameter(sync, gl.SYNC_STATUS)
        : gl.SIGNALED;
      if (status === gl.UNSIGNALED) {
        pendingSyncTimer = window.setTimeout(poll, 4);
      } else {
        if (pendingSync) {
          gl.deleteSync(pendingSync);
          pendingSync = null;
        }
        cb();
      }
    };
    pendingSyncTimer = window.setTimeout(poll, 4);
  };

  const draw = (
    progress: number,
    time: number,
    overrideMouseX?: number,
    overrideMouseY?: number,
  ) => {
    if (disposed || gl.isContextLost()) return;
    const mx = overrideMouseX ?? mouseX;
    const my = overrideMouseY ?? mouseY;

    gl.useProgram(program);
    if (uProgress !== null) gl.uniform1f(uProgress, progress);
    if (uTime !== null) gl.uniform1f(uTime, time);
    if (uMouse !== null) gl.uniform2f(uMouse, mx, my);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    try {
      if (pendingSyncTimer) {
        window.clearTimeout(pendingSyncTimer);
        pendingSyncTimer = 0;
      }
      if (pendingSync && !gl.isContextLost()) {
        gl.deleteSync(pendingSync);
      }
      pendingSync = null;
      window.removeEventListener('mousemove', handleMouseMove);
      if (gl.isContextLost()) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      if (gl.isBuffer(buffer)) {
        gl.deleteBuffer(buffer);
      }
      if (gl.isProgram(program)) {
        gl.useProgram(null);
        if (gl.isShader(vertexShader)) {
          gl.detachShader(program, vertexShader);
          gl.deleteShader(vertexShader);
        }
        if (gl.isShader(fragmentShader)) {
          gl.detachShader(program, fragmentShader);
          gl.deleteShader(fragmentShader);
        }
        gl.deleteProgram(program);
      }
    } catch {
      // Ignore errors on teardown
    }
  };

  resize();
  draw(0, 0);
  return {
    isSoftwareGl,
    getAspect: () => currentAspect,
    getMouse: () => ({ x: mouseX, y: mouseY }),
    draw,
    afterDraw,
    resize,
    dispose,
  };
}
