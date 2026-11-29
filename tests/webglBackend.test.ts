import test from 'node:test';
import assert from 'node:assert/strict';
import {
  acquireWebGLContext,
  isSoftwareRendererString,
  type WebGLContextSource,
} from '../src/scene/webglBackend';

function createMockGl(opts: {
  unmaskedRenderer?: string | null;
  unmaskedVendor?: string | null;
  maskedRenderer?: string;
  maskedVendor?: string;
  hasDebugExt?: boolean;
}) {
  const RENDERER = 0x1f01;
  const VENDOR = 0x1f00;
  const UNMASKED_RENDERER_WEBGL = 0x9246;
  const UNMASKED_VENDOR_WEBGL = 0x9245;

  return {
    RENDERER,
    VENDOR,
    isContextLost: () => false,
    getExtension(name: string) {
      if (name === 'WEBGL_debug_renderer_info' && opts.hasDebugExt !== false) {
        return { UNMASKED_RENDERER_WEBGL, UNMASKED_VENDOR_WEBGL };
      }
      return null;
    },
    getParameter(param: number) {
      if (param === UNMASKED_RENDERER_WEBGL) return opts.unmaskedRenderer ?? '';
      if (param === UNMASKED_VENDOR_WEBGL) return opts.unmaskedVendor ?? '';
      if (param === RENDERER) return opts.maskedRenderer ?? 'WebKit WebGL';
      if (param === VENDOR) return opts.maskedVendor ?? 'WebKit';
      return '';
    },
  } as unknown as WebGL2RenderingContext;
}

test('identifies hardware GPUs vs CPU software rasterizers accurately', () => {
  assert.equal(isSoftwareRendererString('ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11)'), false);
  assert.equal(isSoftwareRendererString('Apple M3 Pro'), false);
  assert.equal(isSoftwareRendererString('AMD Radeon RX 7800 XT'), false);
  assert.equal(isSoftwareRendererString('Intel(R) Iris(R) Xe Graphics'), false);

  assert.equal(isSoftwareRendererString('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))'), true);
  assert.equal(isSoftwareRendererString('llvmpipe (LLVM 15.0.7, 256 bits)'), true);
  assert.equal(isSoftwareRendererString('Microsoft Basic Render Driver'), true);
  assert.equal(isSoftwareRendererString('Apple Software Renderer'), true);
  assert.equal(isSoftwareRendererString('Direct3D11 WARP'), true);
});

test('selects GPU backend automatically when hardware WebGL2 is available', () => {
  const calls: Array<{ id: string; caveat?: boolean; power?: string }> = [];
  const gpuGl = createMockGl({
    unmaskedRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060)',
    unmaskedVendor: 'Google Inc. (NVIDIA)',
  });

  const canvas: WebGLContextSource = {
    getContext(id, options) {
      calls.push({
        id,
        caveat: options?.failIfMajorPerformanceCaveat,
        power: options?.powerPreference,
      });
      if (id === 'webgl2' && options?.failIfMajorPerformanceCaveat === true) {
        return gpuGl;
      }
      return null;
    },
  };

  const result = acquireWebGLContext(canvas, { antialias: false });
  assert.ok(result);
  assert.equal(result.backend, 'gpu');
  assert.equal(result.isSoftwareGl, false);
  assert.equal(result.isWebGL2, true);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], {
    id: 'webgl2',
    caveat: true,
    power: 'high-performance',
  });
});

test('keeps GPU backend even when privacy settings hide WEBGL_debug_renderer_info', () => {
  const maskedGpuGl = createMockGl({
    hasDebugExt: false,
    maskedRenderer: 'Mozilla',
    maskedVendor: 'Mozilla',
  });

  const canvas: WebGLContextSource = {
    getContext(id, options) {
      return id === 'webgl2' && options?.failIfMajorPerformanceCaveat === true ? maskedGpuGl : null;
    },
  };

  const result = acquireWebGLContext(canvas);
  assert.ok(result);
  assert.equal(result.backend, 'gpu');
  assert.equal(result.isSoftwareGl, false);
});

test('automatically falls back to CPU backend when no GPU is available even with masked renderer info', () => {
  const calls: Array<{ id: string; caveat?: boolean; antialias?: boolean }> = [];
  const cpuGl = createMockGl({
    hasDebugExt: false,
    maskedRenderer: 'WebKit WebGL',
    maskedVendor: 'WebKit',
  });

  const canvas: WebGLContextSource = {
    getContext(id, options) {
      calls.push({
        id,
        caveat: options?.failIfMajorPerformanceCaveat,
        antialias: options?.antialias,
      });
      if (options?.failIfMajorPerformanceCaveat) return null;
      return id === 'webgl2' ? cpuGl : null;
    },
  };

  const result = acquireWebGLContext(canvas, { antialias: true });
  assert.ok(result);
  assert.equal(result.backend, 'cpu');
  assert.equal(result.isSoftwareGl, true);
  assert.equal(result.isWebGL2, true);
  assert.deepEqual(
    calls.map((c) => [c.id, c.caveat]),
    [
      ['webgl2', true],
      ['webgl', true],
      ['webgl2', false],
    ],
  );
  assert.equal(calls[2].antialias, false);
});

test('detects CPU backend when driver ignores failIfMajorPerformanceCaveat and exposes SwiftShader/llvmpipe', () => {
  const softwareGl = createMockGl({
    unmaskedRenderer: 'llvmpipe (LLVM 17.0.6, 256 bits)',
    unmaskedVendor: 'Mesa',
  });

  const canvas: WebGLContextSource = {
    getContext(id) {
      return id === 'webgl2' ? softwareGl : null;
    },
  };

  const result = acquireWebGLContext(canvas);
  assert.ok(result);
  assert.equal(result.backend, 'cpu');
  assert.equal(result.isSoftwareGl, true);
});
