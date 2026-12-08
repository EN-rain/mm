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

/**
 * Measures the maximum element-wise deviation of `uCurrToPrevClip` (`prevVP * invCurrVP`)
 * from the 4x4 identity matrix. Returns `0` when the camera pose and projection are stationary.
 */
export function computeClipReprojectionDelta(
  currToPrevClipElements: ArrayLike<number>,
): number {
  let maxDelta = 0;
  for (let i = 0; i < 16; i++) {
    const expected = i % 5 === 0 ? 1 : 0;
    const d = Math.abs(currToPrevClipElements[i] - expected);
    if (d > maxDelta) maxDelta = d;
  }
  return maxDelta;
}

export interface NavigationMotionBlurInput {
  /** `1.0` during camera navigation flights, `~0.7` in explore mode, `0` when stationary/hovering. */
  enabledScale: number;
  /** Frame delta time in seconds (`dt`). */
  dtSec: number;
  /** Maximum deviation of `uCurrToPrevClip` from the 4x4 identity matrix. */
  clipDelta: number;
  /** Reference shutter exposure window in seconds (defaults to `0.015`, ~180-deg shutter at 60fps). */
  targetShutterSec?: number;
}

/**
 * Computes the frame-rate-normalized `uMotionBlurStrength` uniform for Pass 3.
 * Returns `0` whenever navigation blur is disabled or the camera is stationary,
 * allowing the fragment shader to take its zero-overhead single-tap fast path.
 */
export function computeNavigationMotionBlurStrength(
  input: NavigationMotionBlurInput,
): number {
  if (input.enabledScale <= 0.001 || input.clipDelta <= 2.5e-4) {
    return 0;
  }
  const safeDt = Math.max(0.004, Math.min(0.05, input.dtSec || 0.01667));
  const shutterSec = input.targetShutterSec ?? 0.015;
  const dtNorm = Math.min(1.6, shutterSec / safeDt);
  // Smoothly ramp in above the stationary noise floor so eased flight starts/ends never pop
  const ramp = smoothstep(2.5e-4, 2.5e-3, input.clipDelta);
  return input.enabledScale * dtNorm * ramp;
}

/**
 * Reference CPU implementation of the Pass 3 per-pixel depth-reprojected velocity vector
 * (`(prevUv - uv) * strength`, clamped to `maxBlurUv`).
 */
export function reprojectClipVelocityUv(
  u: number,
  v: number,
  rawDepth01: number,
  currToPrevClipElements: ArrayLike<number>,
  strength: number,
  maxBlurUv = 0.026,
): Vec2 {
  if (strength <= 0.001) return { x: 0, y: 0 };
  const clipX = u * 2 - 1;
  const clipY = v * 2 - 1;
  const clipZ = rawDepth01 * 2 - 1;
  const m = currToPrevClipElements;

  const prevX = m[0] * clipX + m[4] * clipY + m[8] * clipZ + m[12];
  const prevY = m[1] * clipX + m[5] * clipY + m[9] * clipZ + m[13];
  const prevW = m[3] * clipX + m[7] * clipY + m[11] * clipZ + m[15];
  if (prevW <= 0.0001) return { x: 0, y: 0 };

  const prevU = (prevX / prevW) * 0.5 + 0.5;
  const prevV = (prevY / prevW) * 0.5 + 0.5;
  let vx = (prevU - u) * strength;
  let vy = (prevV - v) * strength;
  const len = Math.hypot(vx, vy);
  if (len > maxBlurUv && len > 0) {
    const scale = maxBlurUv / len;
    vx *= scale;
    vy *= scale;
  }
  return { x: vx, y: vy };
}



