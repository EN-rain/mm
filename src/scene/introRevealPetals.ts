export const TOTAL_SAKURA_PETALS = 48;
export const TIER0_END = 20;
export const TIER1_END = 38;
export const TIER2_END = 48;

const TAU = Math.PI * 2;

const WIND_LEN = Math.hypot(0.84, 0.54);
export const WIND_DIR_X = 0.84 / WIND_LEN;
export const WIND_DIR_Y = 0.54 / WIND_LEN;
export const PERP_DIR_X = -WIND_DIR_Y;
export const PERP_DIR_Y = WIND_DIR_X;

function clamp(x: number, minVal: number, maxVal: number): number {
  return x < minVal ? minVal : x > maxVal ? maxVal : x;
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function fract(x: number): number {
  return x - Math.floor(x);
}

export function hash11(n: number): number {
  let v = fract(n * 0.1031);
  v *= v + 33.33;
  v *= v + v;
  return fract(v);
}

export interface StaticPetalSpec {
  idx: number;
  tier: 0 | 1 | 2;
  h0: number;
  h1: number;
  h2: number;
  h3: number;
  h4: number;
  h5: number;
  pStart: number;
  pDur: number;
  size: number;
  dofSoft: number;
  baseAlpha: number;
  boundR2: number;
  margin: number;
  spinDir: number;
  flutterFreq: number;
  h4Mix: number;
}

const STATIC_PETALS: readonly StaticPetalSpec[] = Array.from(
  { length: TOTAL_SAKURA_PETALS },
  (_, idx): StaticPetalSpec => {
    const tier: 0 | 1 | 2 = idx < TIER0_END ? 0 : idx < TIER1_END ? 1 : 2;
    const fi = idx + 1;
    const h0 = hash11(fi * 1.37 + 0.19);
    const h1 = hash11(fi * 2.91 + 1.73);
    const h2 = hash11(fi * 4.53 + 3.11);
    const h3 = hash11(fi * 6.17 + 5.29);
    const h4 = hash11(fi * 8.41 + 7.63);
    const h5 = hash11(fi * 11.13 + 9.47);

    let pStart: number;
    let pDur: number;
    let size: number;
    let dofSoft: number;
    let baseAlpha: number;

    if (tier === 0) {
      pStart = 0.05 + h0 * 0.30;
      pDur = 0.54 + h1 * 0.08;
      size = mix(0.032, 0.056, h2);
      dofSoft = 1.25;
      baseAlpha = 0.90;
    } else if (tier === 1) {
      pStart = 0.03 + h0 * 0.33;
      pDur = 0.50 + h1 * 0.10;
      size = mix(0.062, 0.118, h2);
      dofSoft = 1.15;
      baseAlpha = 0.97;
    } else {
      pStart = 0.11 + h0 * 0.34;
      pDur = 0.42 + h1 * 0.09;
      size = mix(0.150, 0.245, h2);
      dofSoft = 3.6;
      baseAlpha = 0.84;
    }

    const boundR = size * 0.70;
    return {
      idx,
      tier,
      h0,
      h1,
      h2,
      h3,
      h4,
      h5,
      pStart,
      pDur,
      size,
      dofSoft,
      baseAlpha,
      boundR2: boundR * boundR,
      margin: size * 1.55,
      spinDir: h0 > 0.5 ? 1 : -1,
      flutterFreq: 4.5 + h4 * 4.0,
      h4Mix: h4 * 0.42,
    };
  },
);

export function getStaticPetalSpecs(): readonly StaticPetalSpec[] {
  return STATIC_PETALS;
}

export interface PetalUniformBuffers {
  /** vec4(center.x, center.y, boundR2, signedAlphaScale) per active petal */
  p0: Float32Array;
  /** vec4(m00, m01, m10, m11) inverse 2D transform from offset d -> local pre-cupped q */
  p1: Float32Array;
  /** vec4(cupK, aa, celLit, specFactor) per active petal */
  p2: Float32Array;
  /** vec4(h4Mix, 0, 0, 0) per active petal */
  p3: Float32Array;
  farEnd: number;
  midEnd: number;
  fgEnd: number;
}

export function createPetalUniformBuffers(): PetalUniformBuffers {
  return {
    p0: new Float32Array(TOTAL_SAKURA_PETALS * 4),
    p1: new Float32Array(TOTAL_SAKURA_PETALS * 4),
    p2: new Float32Array(TOTAL_SAKURA_PETALS * 4),
    p3: new Float32Array(TOTAL_SAKURA_PETALS * 4),
    farEnd: 0,
    midEnd: 0,
    fgEnd: 0,
  };
}

/**
 * Computes frame-invariant kinematics, 3D tumbling surface normals, sun cel-lighting,
 * and inverse-transformed bounding data for all active sakura petals once per frame on CPU,
 * allowing the WebGL2 fragment shader to skip inactive petals and trivial bounding-circle rejects.
 */
export function packActiveSakuraPetals(
  out: PetalUniformBuffers,
  progress: number,
  time: number,
  aspect: number,
  viewportHeight: number,
  mouseX: number,
  mouseY: number,
): void {
  const rawP = clamp(progress, 0, 1);
  if (rawP <= 0.025 || rawP >= 0.985) {
    out.farEnd = 0;
    out.midEnd = 0;
    out.fgEnd = 0;
    return;
  }

  const safeAspect = Math.max(aspect, 0.01);
  const pxSize = Math.max(1 / Math.max(viewportHeight, 1), 0.0009);
  const maxAlong = 0.5 * (safeAspect * Math.abs(WIND_DIR_X) + Math.abs(WIND_DIR_Y));
  const maxPerp = 0.5 * (safeAspect * Math.abs(PERP_DIR_X) + Math.abs(PERP_DIR_Y));

  const mouseSway = (clamp(mouseY, 0, 1) - 0.5) * 0.11;
  const mouseSunX = (clamp(mouseX, 0, 1) - 0.5) * 0.18;

  const rawSunX = -0.46 + mouseSunX;
  const rawSunY = 0.62;
  const rawSunZ = 0.74;
  const sunLen = Math.hypot(rawSunX, rawSunY, rawSunZ);
  const sunX = rawSunX / sunLen;
  const sunY = rawSunY / sunLen;
  const sunZ = rawSunZ / sunLen;

  const hRawX = sunX;
  const hRawY = sunY;
  const hRawZ = sunZ + 1.0;
  const hLen = Math.hypot(hRawX, hRawY, hRawZ);
  const halfX = hRawX / hLen;
  const halfY = hRawY / hLen;
  const halfZ = hRawZ / hLen;

  let writeIdx = 0;
  let farEnd = 0;
  let midEnd = 0;

  for (let i = 0; i < TOTAL_SAKURA_PETALS; i++) {
    if (i === TIER0_END) farEnd = writeIdx;
    else if (i === TIER1_END) midEnd = writeIdx;

    const spec = STATIC_PETALS[i];
    const pt = (rawP - spec.pStart) / spec.pDur;
    if (pt <= 0.001 || pt >= 0.999) continue;

    const lifeEnv = smoothstep(0.0, 0.09, pt) * (1.0 - smoothstep(0.88, 1.0, pt));
    const alphaScale = lifeEnv * spec.baseAlpha;
    if (alphaScale <= 0.0002) continue;

    let travel = pt * pt * (2.4 - 1.4 * pt);
    travel = mix(pt, travel, 0.42);

    const alongPos = mix(-maxAlong - spec.margin, maxAlong + spec.margin, travel);
    const lane = (spec.h3 * 2.0 - 1.0) * maxPerp * (spec.tier === 2 ? 0.86 : 0.96);
    const sway =
      0.13 * Math.sin(alongPos * 2.2 - rawP * 2.8) +
      0.085 * Math.sin(pt * spec.flutterFreq + spec.h5 * TAU) +
      mouseSway * (spec.tier === 2 ? 1.5 : 0.9);

    const laneTotal = lane + sway;
    const cx = WIND_DIR_X * alongPos + PERP_DIR_X * laneTotal;
    const cy = WIND_DIR_Y * alongPos + PERP_DIR_Y * laneTotal;

    const rotZ =
      spec.h1 * TAU + pt * (2.8 + spec.h4 * 3.6) * spec.spinDir + time * 0.45 * spec.spinDir;
    const tiltX = spec.h2 * TAU + pt * (4.4 + spec.h5 * 4.8);
    const tiltY = spec.h3 * TAU + pt * (3.2 + spec.h0 * 4.2);

    const cX = Math.cos(tiltX);
    const sX = Math.sin(tiltX);
    const cY = Math.cos(tiltY);
    const sY = Math.sin(tiltY);

    const scX = (cX >= 0 ? 1 : -1) * Math.max(Math.abs(cX), 0.19);
    const scY = (cY >= 0 ? 1 : -1) * Math.max(Math.abs(cY), 0.19);

    const cosNegRZ = Math.cos(-rotZ);
    const sinNegRZ = Math.sin(-rotZ);
    const invSX = 1 / (spec.size * scX);
    const invSY = 1 / (spec.size * scY);

    const foreshorten = Math.max(Math.min(Math.abs(scX), Math.abs(scY)), 0.19);
    const aa = Math.max((pxSize * spec.dofSoft) / Math.max(spec.size * foreshorten, 0.014), 0.01);

    const facing = cX * cY;
    let nx = sY * 0.78;
    let ny = sX * 0.78;
    let nz = facing;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    nx /= nLen;
    ny /= nLen;
    nz /= nLen;
    if (nz < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }

    const diff = clamp((nx * sunX + ny * sunY + nz * sunZ) * 0.58 + 0.48, 0, 1);
    const specDot = Math.max(nx * halfX + ny * halfY + nz * halfZ, 0);
    const specAmt = Math.pow(specDot, 14.0) * 0.58;
    const celLit = mix(diff, smoothstep(0.30, 0.78, diff), 0.55);

    const off = writeIdx * 4;
    out.p0[off] = cx;
    out.p0[off + 1] = cy;
    out.p0[off + 2] = spec.boundR2;
    out.p0[off + 3] = facing >= 0 ? alphaScale : -alphaScale;

    // Column-major mat2(c, -s, s, c) * d matches (c*dx + s*dy, -s*dx + c*dy)
    out.p1[off] = cosNegRZ * invSX;
    out.p1[off + 1] = sinNegRZ * invSX;
    out.p1[off + 2] = -sinNegRZ * invSY;
    out.p1[off + 3] = cosNegRZ * invSY;

    out.p2[off] = 0.15 * sY;
    out.p2[off + 1] = aa;
    out.p2[off + 2] = celLit;
    out.p2[off + 3] = specAmt;

    out.p3[off] = spec.h4Mix;
    out.p3[off + 1] = 0;
    out.p3[off + 2] = 0;
    out.p3[off + 3] = 0;

    writeIdx += 1;
  }

  if (TOTAL_SAKURA_PETALS <= TIER0_END) farEnd = writeIdx;
  if (TOTAL_SAKURA_PETALS <= TIER1_END) midEnd = writeIdx;

  out.farEnd = farEnd;
  out.midEnd = midEnd;
  out.fgEnd = writeIdx;
}
