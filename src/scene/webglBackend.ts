export type WebGLComputeBackend = 'gpu' | 'cpu';

export interface AcquiredWebGLContext {
  gl: WebGLRenderingContext | WebGL2RenderingContext;
  backend: WebGLComputeBackend;
  isSoftwareGl: boolean;
  isWebGL2: boolean;
  rendererLabel: string;
}

export interface WebGLContextSource {
  getContext: (
    contextId: 'webgl2' | 'webgl',
    options?: WebGLContextAttributes,
  ) => WebGLRenderingContext | WebGL2RenderingContext | RenderingContext | null;
}

const SOFTWARE_RENDERER_PATTERN =
  /SwiftShader|Subzero|llvmpipe|softpipe|swrast|Software|Basic Render|Mesa OffScreen|OSMesa|WARP|VirtualBox|VMware|SVGA3D|Direct3D11.*CPU/i;

export function isSoftwareRendererString(renderer: string, vendor = ''): boolean {
  return SOFTWARE_RENDERER_PATTERN.test(renderer) || SOFTWARE_RENDERER_PATTERN.test(vendor);
}

export function inspectWebGLContext(
  gl: WebGLRenderingContext | WebGL2RenderingContext | null,
): { isSoftware: boolean; rendererLabel: string } {
  if (!gl) {
    return { isSoftware: true, rendererLabel: 'unavailable' };
  }
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(
      gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '',
    );
    const vendor = String(
      gl.getParameter(ext ? ext.UNMASKED_VENDOR_WEBGL : gl.VENDOR) ?? '',
    );
    const label = renderer || vendor || 'unknown';
    return {
      isSoftware: isSoftwareRendererString(renderer, vendor),
      rendererLabel: label,
    };
  } catch {
    return { isSoftware: false, rendererLabel: 'unknown' };
  }
}

function tryGetContext(
  canvas: WebGLContextSource,
  contextId: 'webgl2' | 'webgl',
  attrs: WebGLContextAttributes,
): WebGLRenderingContext | WebGL2RenderingContext | null {
  try {
    const ctx = canvas.getContext(contextId, attrs);
    if (!ctx) return null;
    const gl = ctx as WebGLRenderingContext | WebGL2RenderingContext;
    if (typeof gl.isContextLost === 'function' && gl.isContextLost()) {
      return null;
    }
    return gl;
  } catch {
    return null;
  }
}

/**
 * Automatically selects hardware GPU rendering whenever a GPU is available,
 * and seamlessly falls back to CPU/software WebGL rendering when no GPU is present
 * (including when browsers mask WEBGL_debug_renderer_info for privacy).
 */
export function acquireWebGLContext(
  canvas: WebGLContextSource,
  baseAttrs: Omit<WebGLContextAttributes, 'failIfMajorPerformanceCaveat' | 'powerPreference'> = {},
  options: { requireWebGL2?: boolean } = {},
): AcquiredWebGLContext | null {
  const requireWebGL2 = options.requireWebGL2 ?? false;
  const gpuAttrs: WebGLContextAttributes = {
    ...baseAttrs,
    powerPreference: 'high-performance',
    failIfMajorPerformanceCaveat: true,
  };
  const cpuFallbackAttrs: WebGLContextAttributes = {
    ...baseAttrs,
    antialias: false,
    powerPreference: 'default',
    failIfMajorPerformanceCaveat: false,
  };

  // 1. Prefer hardware GPU (WebGL2 first, then WebGL1 if allowed)
  const gpuAttempts: Array<'webgl2' | 'webgl'> = requireWebGL2 ? ['webgl2'] : ['webgl2', 'webgl'];
  for (let i = 0; i < gpuAttempts.length; i++) {
    const id = gpuAttempts[i];
    const gl = tryGetContext(canvas, id, gpuAttrs);
    if (gl) {
      const info = inspectWebGLContext(gl);
      const isSoftwareGl = info.isSoftware;
      return {
        gl,
        backend: isSoftwareGl ? 'cpu' : 'gpu',
        isSoftwareGl,
        isWebGL2: id === 'webgl2',
        rendererLabel: info.rendererLabel,
      };
    }
  }

  // 2. No hardware GPU available -> automatically fall back to CPU software WebGL
  const cpuAttempts: Array<'webgl2' | 'webgl'> = requireWebGL2 ? ['webgl2'] : ['webgl2', 'webgl'];
  for (let i = 0; i < cpuAttempts.length; i++) {
    const id = cpuAttempts[i];
    const gl = tryGetContext(canvas, id, cpuFallbackAttrs);
    if (gl) {
      const info = inspectWebGLContext(gl);
      return {
        gl,
        backend: 'cpu',
        isSoftwareGl: true,
        isWebGL2: id === 'webgl2',
        rendererLabel: info.rendererLabel,
      };
    }
  }

  return null;
}
