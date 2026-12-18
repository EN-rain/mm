/**
 * Pure mathematical & scheduling helpers backing lossless render-pipeline
 * and resource-prefetch optimizations.
 */

export interface Vec2 {
  x: number;
  y: number;
}

/**
 * Computes `(rot * vec2(ox, oy)) * vec2(radX, radY)` using the pre-folded
 * column-major GLSL `mat2(ca * radX, -sa * radY, sa * radX, ca * radY)` form.
 */
export function applyFoldedAoRotRad(
  ca: number,
  sa: number,
  radX: number,
  radY: number,
  ox: number,
  oy: number,
): Vec2 {
  const m00 = ca * radX;
  const m10 = -sa * radY;
  const m01 = sa * radX;
  const m11 = ca * radY;
  return {
    x: m00 * ox + m01 * oy,
    y: m10 * ox + m11 * oy,
  };
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Spec-compliant branchless SSAO tap contribution used in the 4-wide SIMD
 * `aoTap4` GLSL shader (`smoothstep` always receives `edge0 < edge1`).
 */
export function evaluateAoTapBranchless(dC: number, sampleDepth: number): number {
  const diff = dC - sampleDepth;
  return smoothstep(0.014, 0.095, diff) * (1 - smoothstep(0.08, 0.48, diff));
}

/**
 * Packs normalized linear depth `dC / far` into 8-bit `dHi` exactly like `aoMat`,
 * returning `1.0` for sky pixels (`dC >= far * 0.95`).
 */
export function packAoDepthHi(dC: number, far: number): number {
  if (dC >= far * 0.95) return 1.0;
  const dNorm = Math.max(0, Math.min(0.9999, dC / Math.max(1, far)));
  return Math.floor(dNorm * 255.0) / 255.0;
}

/**
 * Threshold used by `aoBlurMat` to early-out on sky pixels (`c.g > 0.998`)
 * without ever matching valid packed geometry depths (max `254 / 255 ≈ 0.99608`).
 */
export const AO_BLUR_SKY_DEPTH_HI_THRESHOLD = 0.998;

export function isSkyPackedDepthHi(dHi: number): boolean {
  return dHi > AO_BLUR_SKY_DEPTH_HI_THRESHOLD;
}

export interface PrefetchCandidate {
  href: string;
  category: 'desktop-os' | 'diary' | 'scene-texture';
}

/**
 * Filters resource entries down to deferred UI/diary images not already streamed
 * into `THREE.Cache` by `assetPreloader.ts`, preventing duplicate startup downloads
 * and browser unused-preload warnings.
 */
export function selectDeferredPrefetchEntries<T extends PrefetchCandidate>(
  entries: readonly T[],
  threeCacheUrls: ReadonlySet<string>,
): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (entry.category === 'scene-texture') continue;
    if (threeCacheUrls.has(entry.href)) continue;
    if (seen.has(entry.href)) continue;
    seen.add(entry.href);
    result.push(entry);
  }
  return result;
}

export interface GeometryBufferCacheInput {
  buffersValid: boolean;
  isDynamicGeometry: boolean;
  meshEntriesCount: number;
  cachedMeshEntriesCount: number;
  cameraFov: number;
  cachedCameraFov: number;
  cameraAspect: number;
  cachedCameraAspect: number;
  cameraMatrixElements: ArrayLike<number>;
  cachedMatrixElements: ArrayLike<number>;
  epsilon?: number;
}

/**
 * Determines whether the cached view-space normal buffer (`normalRT`) and half-res
 * bilateral SSAO buffer (`aoRT_B`) can be reused losslessly on the current frame.
 *
 * When the camera transform/projection and all depth-writing solid geometry are
 * unchanged (only non-depth-writing dust motes, teacup steam, or 2D monitor canvas
 * pixels animate), `normalRT` and `aoRT_B` are bit-for-bit identical to the
 * previous frame and Passes 2, 2a, and 2b can be skipped safely.
 */
export function canReuseGeometryBuffers(input: GeometryBufferCacheInput): boolean {
  if (!input.buffersValid || input.isDynamicGeometry) return false;
  if (input.meshEntriesCount <= 0 || input.meshEntriesCount !== input.cachedMeshEntriesCount) {
    return false;
  }
  const eps = input.epsilon ?? 1e-5;
  if (
    Math.abs(input.cameraFov - input.cachedCameraFov) > eps ||
    Math.abs(input.cameraAspect - input.cachedCameraAspect) > eps
  ) {
    return false;
  }
  const cur = input.cameraMatrixElements;
  const prev = input.cachedMatrixElements;
  for (let i = 0; i < 16; i++) {
    if (Math.abs(cur[i] - prev[i]) > eps) {
      return false;
    }
  }
  return true;
}

export type StationaryBackdropAction = 'bypass' | 'capture' | 'reuse';

export interface StationaryBackdropPlanInput {
  supportsBlit: boolean;
  reuseGeometryPasses: boolean;
  isDynamicGeometry: boolean;
  staticBackdropValid: boolean;
  hasAmbientOverlays: boolean;
}

/**
 * Decides whether Pass 1 (`colorRT`) can reuse a hardware-blitted static backdrop
 * on stationary frames where only lightweight non-depth-writing ambient overlays
 * (floating dust motes, teacup steam) animate.
 *
 * - `'bypass'`: Camera or solid geometry is moving, or blit is unavailable -> normal Pass 1.
 * - `'capture'`: First settled frame -> render static scene without ambient overlays, hardware
 *   `blitFramebuffer` color into `staticColorRT`, then draw ambient overlays onto `colorRT`.
 * - `'reuse'`: Subsequent settled frames -> hardware `blitFramebuffer` `staticColorRT -> colorRT`
 *   (preserving `colorRT.depthTexture` untouched), then draw ONLY ambient overlays (2 draw calls).
 */
export function planStationaryBackdropPass(
  input: StationaryBackdropPlanInput,
): StationaryBackdropAction {
  if (
    !input.supportsBlit ||
    !input.reuseGeometryPasses ||
    input.isDynamicGeometry ||
    !input.hasAmbientOverlays
  ) {
    return 'bypass';
  }
  return input.staticBackdropValid ? 'reuse' : 'capture';
}

export const INK_AA = {
  rawUiAlphaLimit: 0.49,
  inkRampStart: 0.51,
  inkRampEnd: 0.56,
  contrastRampStart: 0.035,
  contrastRampEnd: 0.10,
  maxMix: 0.7,
} as const;

/** CPU reference for the ink pass's coverage and contrast gates. */
export function computeInkAntiAliasMix(
  centerAlpha: number,
  neighborAlphas: readonly [number, number, number, number],
  localContrast: number,
): number {
  const { rawUiAlphaLimit, inkRampStart, inkRampEnd, contrastRampStart, contrastRampEnd, maxMix } = INK_AA;
  if (Math.min(centerAlpha, ...neighborAlphas) < rawUiAlphaLimit) return 0;
  return maxMix *
    smoothstep(inkRampStart, inkRampEnd, Math.max(centerAlpha, ...neighborAlphas)) *
    smoothstep(contrastRampStart, contrastRampEnd, localContrast);
}
