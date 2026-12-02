export interface RevealPreset {
  id: number;
  name: string;
  quadFs: string;
  particleVs: string;
  particleFs: string;
  hasParticles?: boolean;
}

function clamp01(x: number): number {
  return x <= 0 ? 0 : x >= 1 ? 1 : x;
}

function easeOutQuartTs(x: number): number {
  const u = clamp01(x);
  const m = 1 - u;
  const m2 = m * m;
  return 1 - m2 * m2;
}

function easeInOutCubicTs(x: number): number {
  const u = clamp01(x);
  if (u < 0.5) return 4 * u * u * u;
  const m = -2 * u + 2;
  return 1 - m * m * m * 0.5;
}

function easeInOutQuartTs(x: number): number {
  const u = clamp01(x);
  if (u < 0.5) {
    const u2 = u * u;
    return 8 * u2 * u2;
  }
  const m = -2 * u + 2;
  const m2 = m * m;
  return 1 - m2 * m2 * 0.5;
}

function easeOutBackTs(x: number): number {
  const u = clamp01(x);
  const c1 = 1.32;
  const c3 = 2.32;
  const m = u - 1.0;
  const m2 = m * m;
  return 1.0 + c3 * m2 * m + c1 * m2;
}

function smoothstepTs(edge0: number, edge1: number, x: number): number {
  const u = clamp01((x - edge0) / Math.max(0.00001, edge1 - edge0));
  return u * u * (3.0 - 2.0 * u);
}

export interface PictureWindowGeometry {
  safeAspect: number;
  hw: number;
  winCenterX: number;
  winCenterY: number;
  winHalfX: number;
  winHalfY: number;
  envSlideU: number;
  flapOpenU: number;
  envDownU: number;
  picRiseU: number;
  devU: number;
  envDropU: number;
  zoomU: number;
  envVis: number;
  picScale: number;
  sceneScale0: number;
  centerU: number;
  envPosX: number;
  envPosY: number;
  envTilt: number;
  cosEnvTilt: number;
  sinEnvTilt: number;
  picPosX: number;
  picPosY: number;
  picTilt: number;
  cosPicTilt: number;
  sinPicTilt: number;
  mouseOffX: number;
  mouseOffY: number;
}

export function computePictureWindowGeometry(
  t: number,
  aspect: number,
  mouseX: number,
  mouseY: number,
): PictureWindowGeometry {
  const safeAspect = Math.max(0.2, aspect || 1);
  const hw = 0.5 * safeAspect;

  // Beat 1: Mail slides from bottom to center (0.01 -> 0.18)
  // Beat 2: Envelope opens at center (0.16 -> 0.29)
  // Beat 3: Envelope moves down a bit while Picture Frame moves up to center (0.24 -> 0.47)
  // Beat 4: Centered Picture Frame & 3D scene zoom together to full screen (0.53 -> 0.96)
  const envSlideU = easeOutQuartTs((t - 0.01) / 0.17);
  const flapOpenU = easeInOutCubicTs((t - 0.16) / 0.13);
  const envDownU = easeInOutCubicTs((t - 0.24) / 0.22);
  const picRiseU = easeOutBackTs(clamp01((t - 0.24) / 0.23));
  const devU = easeInOutCubicTs((t - 0.27) / 0.24);
  const envDropU = easeInOutCubicTs((t - 0.52) / 0.23);
  const zoomU = easeInOutQuartTs((t - 0.53) / 0.43);
  const envVis = 1.0 - smoothstepTs(0.71, 0.79, t);

  const winCenterX = 0.0;
  const winCenterY = 0.026;
  const winHalfX = 0.240;
  const winHalfY = 0.140;

  const targetScale = Math.max((hw + 0.12) / winHalfX, (0.5 + 0.12) / winHalfY);
  const picScale = 1.0 + (targetScale - 1.0) * zoomU;

  // Scale of the full 3D scene at picScale = 1.0 so the whole 3D bedroom fits inside the Polaroid window
  const sceneScale0 = Math.min(
    0.92,
    Math.max((winHalfX + 0.014) / hw, (winHalfY + 0.014) / 0.5),
  );
  const fullPicScale = 1.0 / sceneScale0;
  const zoomUFull = Math.max(
    0.15,
    Math.min(1.0, (fullPicScale - 1.0) / Math.max(0.001, targetScale - 1.0)),
  );
  const centerU = smoothstepTs(0.0, zoomUFull, zoomU);

  const envStartY = -0.78;
  const envCenterY = 0.0;
  const envPosX = 0.0;
  const envPosY =
    envStartY +
    (envCenterY - envStartY) * envSlideU -
    envDownU * 0.275 -
    envDropU * 0.70;
  const envTilt = -0.05 * (1.0 - envSlideU);

  const picTuckedX = envPosX;
  const picTuckedY = envPosY - 0.010;
  const picRisenX = 0.0;
  const picRisenY = 0.052;

  const risenX = picTuckedX + (picRisenX - picTuckedX) * picRiseU;
  const risenY = picTuckedY + (picRisenY - picTuckedY) * picRiseU;

  const picPosX = risenX + (-winCenterX * picScale - risenX) * centerU;
  const picPosY = risenY + (-winCenterY * picScale - risenY) * centerU;

  const tiltRisen = envTilt + (0.018 * Math.sin(picRiseU * Math.PI) - envTilt) * picRiseU;
  const picTilt = tiltRisen * (1.0 - centerU);

  const sinT = Math.sin(t * Math.PI) * (1.0 - centerU);
  const mouseOffX = (mouseX - 0.5) * safeAspect * 0.015 * sinT;
  const mouseOffY = (mouseY - 0.5) * 0.015 * sinT;

  const cosEnvTilt = Math.cos(envTilt);
  const sinEnvTilt = Math.sin(envTilt);
  const cosPicTilt = Math.cos(picTilt);
  const sinPicTilt = Math.sin(picTilt);

  return {
    safeAspect,
    hw,
    winCenterX,
    winCenterY,
    winHalfX,
    winHalfY,
    envSlideU,
    flapOpenU,
    envDownU,
    picRiseU,
    devU,
    envDropU,
    zoomU,
    envVis,
    picScale,
    sceneScale0,
    centerU,
    envPosX,
    envPosY,
    envTilt,
    cosEnvTilt,
    sinEnvTilt,
    picPosX,
    picPosY,
    picTilt,
    cosPicTilt,
    sinPicTilt,
    mouseOffX,
    mouseOffY,
  };
}

function formatClipPathFromGeometry(t: number, g: PictureWindowGeometry): string {
  if (t < 0.225) {
    return 'none';
  }
  if (t >= 0.985) {
    return 'polygon(0% 0%, 0% 0%, 0% 0%)';
  }

  // Constant screen-space inset inside the opaque cream paper mat border [winHalf .. picHalf]
  const borderOverlap = 0.008 / g.picScale;
  const holeHalfX = g.winHalfX + borderOverlap;
  const holeHalfY = g.winHalfY + borderOverlap;

  const x0 = g.winCenterX - holeHalfX;
  const x1 = g.winCenterX + holeHalfX;
  const y0 = g.winCenterY + holeHalfY;
  const y1 = g.winCenterY - holeHalfY;

  const cosA = g.cosPicTilt;
  const sinA = g.sinPicTilt;
  const invAspect = 1.0 / g.safeAspect;

  const projectCorner = (fx: number, fy: number): string => {
    const px = g.picPosX + g.picScale * (cosA * fx + sinA * fy);
    const py = g.picPosY + g.picScale * (-sinA * fx + cosA * fy);
    const uvX = 0.5 + (px + g.mouseOffX) * invAspect;
    const uvY = 0.5 + (py + g.mouseOffY);
    return `${(uvX * 100).toFixed(2)}% ${((1.0 - uvY) * 100).toFixed(2)}%`;
  };

  const p0 = projectCorner(x0, y0);
  const p1 = projectCorner(x1, y0);
  const p2 = projectCorner(x1, y1);
  const p3 = projectCorner(x0, y1);

  return `polygon(evenodd, -20% -20%, 120% -20%, 120% 120%, -20% 120%, -20% -20%, ${p0}, ${p1}, ${p2}, ${p3}, ${p0})`;
}

function formatSceneTransformFromGeometry(t: number, g: PictureWindowGeometry): string {
  if (t <= 0.001 || t >= 0.985) {
    return 'none';
  }

  const sceneScale = Math.min(1.0, g.picScale * g.sceneScale0);
  const cosA = g.cosPicTilt;
  const sinA = g.sinPicTilt;

  // World position of the Polaroid's inner photo window center (winCenterX, winCenterY)
  const winWorldX =
    g.picPosX + g.picScale * (cosA * g.winCenterX + sinA * g.winCenterY) + g.mouseOffX;
  const winWorldY =
    g.picPosY + g.picScale * (-sinA * g.winCenterX + cosA * g.winCenterY) + g.mouseOffY;

  const txPct = (winWorldX / g.safeAspect) * 100;
  const tyPct = -winWorldY * 100;

  if (
    sceneScale >= 0.9999 &&
    Math.abs(txPct) < 0.005 &&
    Math.abs(tyPct) < 0.005 &&
    Math.abs(g.picTilt) < 0.0005
  ) {
    return 'none';
  }

  return `translate3d(${txPct.toFixed(3)}%, ${tyPct.toFixed(3)}%, 0px) rotate(${g.picTilt.toFixed(5)}rad) scale(${sceneScale.toFixed(5)})`;
}

/**
 * Single-pass DOM state helper that computes both `#loading-ui` clip-path and
 * `#canvas-container` 3D scene transform from a single geometry evaluation.
 */
export function computePictureFrameDomState(
  progress: number,
  aspect: number,
  mouseX = 0.5,
  mouseY = 0.5,
): { clipPath: string; sceneTransform: string; geometry: PictureWindowGeometry } {
  const t = clamp01(progress);
  const geometry = computePictureWindowGeometry(t, aspect, mouseX, mouseY);
  return {
    clipPath: formatClipPathFromGeometry(t, geometry),
    sceneTransform: formatSceneTransformFromGeometry(t, geometry),
    geometry,
  };
}

/**
 * Computes an evenodd CSS polygon clip-path that cuts out the exact 4-corner
 * inner photo window of the emerging Polaroid Picture Frame on `#loading-ui` (z-10)
 * while its edges stay tucked inside the opaque cream paper mat border drawn on
 * `#reveal-canvas` (z-20).
 */
export function computePictureWindowClipPath(
  progress: number,
  aspect: number,
  mouseX = 0.5,
  mouseY = 0.5,
): string {
  const t = clamp01(progress);
  if (t < 0.225) {
    return 'none';
  }
  if (t >= 0.985) {
    return 'polygon(0% 0%, 0% 0%, 0% 0%)';
  }
  const g = computePictureWindowGeometry(t, aspect, mouseX, mouseY);
  return formatClipPathFromGeometry(t, g);
}

/**
 * Computes the CSS 3D transform (`translate3d(...) rotate(...) scale(...)`) applied
 * to `#canvas-container` so the entire 3D bedroom is framed inside the Polaroid
 * picture window, rises out of the envelope pocket with the picture frame, settles
 * at the center of the screen, and zooms smoothly to `scale(1)` as the picture frame
 * expands to full screen.
 */
export function computePictureSceneTransform(
  progress: number,
  aspect: number,
  mouseX = 0.5,
  mouseY = 0.5,
): string {
  const t = clamp01(progress);
  if (t <= 0.001 || t >= 0.985) {
    return 'none';
  }
  const g = computePictureWindowGeometry(t, aspect, mouseX, mouseY);
  return formatSceneTransformFromGeometry(t, g);
}

const COMMON_HEADER = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform float uProgress;
uniform float uTime;
uniform float uAspect;
uniform vec2 uMouse;
uniform float uTransparentBg;

const float PI = 3.14159265359;
const float TAU = 6.28318530718;

// Signature Cel-Shaded Pastel Palette (LOADING_REVEAL_AGENT_PROMPT.md)
const vec3 COL_BLUSH    = vec3(0.965, 0.847, 0.886); // #f6d8e2
const vec3 COL_SUNLIT   = vec3(1.000, 0.937, 0.945); // #ffeff1
const vec3 COL_CREAM    = vec3(1.000, 0.953, 0.886); // #fff3e2
const vec3 COL_LAVENDER = vec3(0.898, 0.824, 0.929); // #e5d2ed
const vec3 COL_ROSE     = vec3(0.953, 0.753, 0.827); // #f3c0d3
const vec3 COL_GOLD     = vec3(1.000, 0.898, 0.659); // #ffe5a8
const vec3 COL_BRASS_DK = vec3(0.845, 0.675, 0.420); // shaded brass
const vec3 COL_BERRY    = vec3(0.651, 0.227, 0.314); // #a63a50
const vec3 COL_INK      = vec3(0.353, 0.204, 0.329); // #5a3454
const vec3 COL_EMUL_DK  = vec3(0.335, 0.195, 0.325); // glossy unexposed instant film
const vec3 COL_EMUL_MD  = vec3(0.565, 0.415, 0.565); // mid-tone emulsion sheen
const vec3 COL_SHADOW   = vec3(0.220, 0.110, 0.204); // soft studio drop shadow

float sq(float x) {
  return x * x;
}

// Exact pixel-matched radial loading screen backdrop at t = 0.00
vec3 evalRestBackdrop(vec2 uv, float aspect) {
  vec3 blushBase   = vec3(0.965, 0.847, 0.886); // #f6d8e2
  vec3 sunlitCream = vec3(1.000, 0.937, 0.945); // #ffeff1
  vec3 softRose    = vec3(0.886, 0.706, 0.769); // #e2b4c4
  float sunGrad = 1.0 - smoothstep(0.0, 1.42, length((uv - vec2(0.18, 0.85)) * vec2(aspect * 0.70, 1.0)));
  float cornerGrad = smoothstep(0.30, 1.42, length(uv - vec2(0.18, 0.85)));
  vec3 col = mix(blushBase, sunlitCream, sunGrad * 0.54);
  return mix(col, softRose, cornerGrad * 0.13);
}

mat2 rot2D(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

// Premultiplied Porter-Duff source-over
vec4 compositeOver(vec4 dst, vec3 srcCol, float srcAlpha) {
  float a = clamp(srcAlpha, 0.0, 1.0);
  return vec4(srcCol * a + dst.rgb * (1.0 - a), a + dst.a * (1.0 - a));
}

float easeOutCubic(float x) {
  float u = clamp(x, 0.0, 1.0);
  float m = 1.0 - u;
  return 1.0 - m * m * m;
}

float easeOutQuart(float x) {
  float u = clamp(x, 0.0, 1.0);
  float m = 1.0 - u;
  float m2 = m * m;
  return 1.0 - m2 * m2;
}

float easeInOutCubic(float x) {
  float u = clamp(x, 0.0, 1.0);
  float m = -2.0 * u + 2.0;
  return u < 0.5 ? 4.0 * u * u * u : 1.0 - (m * m * m) * 0.5;
}

float easeInOutQuart(float x) {
  float u = clamp(x, 0.0, 1.0);
  float u2 = u * u;
  float m = -2.0 * u + 2.0;
  float m2 = m * m;
  return u < 0.5 ? 8.0 * u2 * u2 : 1.0 - (m2 * m2) * 0.5;
}

float easeOutBack(float x) {
  float u = clamp(x, 0.0, 1.0);
  float c1 = 1.32;
  float c3 = 2.32;
  float m = u - 1.0;
  float m2 = m * m;
  return 1.0 + c3 * m2 * m + c1 * m2;
}

float sdCircle(vec2 p, float r) {
  return length(p) - r;
}

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

float sdCapsule(vec2 p, vec2 a, vec2 b, float r) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  return length(pa - ba * h) - r;
}

float sdTriangle(vec2 p, vec2 p0, vec2 p1, vec2 p2) {
  vec2 e0 = p1 - p0, e1 = p2 - p1, e2 = p0 - p2;
  vec2 v0 = p - p0, v1 = p - p1, v2 = p - p2;
  vec2 pq0 = v0 - e0 * clamp(dot(v0, e0) / max(dot(e0, e0), 1e-6), 0.0, 1.0);
  vec2 pq1 = v1 - e1 * clamp(dot(v1, e1) / max(dot(e1, e1), 1e-6), 0.0, 1.0);
  vec2 pq2 = v2 - e2 * clamp(dot(v2, e2) / max(dot(e2, e2), 1e-6), 0.0, 1.0);
  float s = sign(e0.x * e2.y - e0.y * e2.x);
  vec2 d = min(min(vec2(dot(pq0, pq0), s * (v0.x * e0.y - v0.y * e0.x)),
                   vec2(dot(pq1, pq1), s * (v1.x * e1.y - v1.y * e1.x))),
                   vec2(dot(pq2, pq2), s * (v2.x * e2.y - v2.y * e2.x)));
  return -sqrt(d.x) * sign(d.y);
}

float sdStar4(vec2 p, float r) {
  vec2 q = abs(p) / max(r, 1e-4);
  return (pow(q.x, 0.56) + pow(q.y, 0.56) - 1.0) * r;
}

float aaFill(float d, float px) {
  return 1.0 - smoothstep(-px, px, d);
}

float aaStroke(float d, float halfW, float px) {
  return 1.0 - smoothstep(halfW - px, halfW + px, abs(d));
}

vec4 celShape(vec4 dst, float d, vec3 fillCol, float inkW, float px) {
  dst = compositeOver(dst, fillCol, aaFill(d, px));
  if (inkW > 0.0) {
    dst = compositeOver(dst, COL_INK, aaStroke(d, inkW * 0.5, px));
  }
  return dst;
}

// Glossy instant-film emulsion + champagne-gold chemical develop wave inside picture frame
vec4 evalPictureEmulsion(vec2 localP, float dChem, float inWinMask, float sheenPhase) {
  if (inWinMask <= 0.001 || dChem <= -0.055) return vec4(0.0);
  float emulA = smoothstep(-0.018, 0.032, dChem) * inWinMask;
  vec3 col = mix(COL_EMUL_DK, COL_EMUL_MD, smoothstep(-0.26, 0.26, localP.x + localP.y) * 0.65);
  // Twin diagonal optical glass reflection bands across the instant film surface
  float diag = localP.x * 0.78 - localP.y * 0.62 + sheenPhase;
  float gloss1 = exp(-sq(diag / 0.064));
  float gloss2 = exp(-sq((diag - 0.14) / 0.028));
  col = mix(col, COL_SUNLIT, (gloss1 * 0.26 + gloss2 * 0.18));
  // Luminous champagne-gold & rose chemical development wave rim
  float waveGlow = exp(-sq(dChem / 0.032));
  vec3 waveCol = mix(COL_ROSE, COL_GOLD, smoothstep(-0.025, 0.020, dChem));
  col = mix(col, waveCol, waveGlow * 0.88);
  col = mix(col, COL_CREAM, exp(-sq(dChem / 0.011)) * 0.94);
  return vec4(col, emulA);
}

// Sculpted Polaroid Picture Frame emerging from the wax-sealed keepsake envelope pocket
void drawEmergingPictureFrame(
  inout vec4 outCol,
  vec2 p,
  vec2 fp,
  vec2 picPos,
  mat2 invR,
  float picScale,
  vec2 outerHalf,
  vec2 winCenter,
  vec2 winHalf,
  float devU,
  float zoomU,
  float px,
  float clipPocketY,
  float dCardOuter,
  float dWinInner
) {
  // Fast local bounding-box reject outside the picture frame and its cast shadow
  if (abs(fp.x) > outerHalf.x + 0.055 || abs(fp.y) > outerHalf.y + 0.055) {
    return;
  }

  float pxS = px / picScale;
  float pocketMask = (clipPocketY < 50.0) ? smoothstep(clipPocketY - 0.004, clipPocketY + 0.004, p.y) : 1.0;
  if (pocketMask <= 0.001) {
    return;
  }

  float inCard = aaFill(dCardOuter, pxS) * pocketMask;
  float inWin  = aaFill(dWinInner, pxS) * pocketMask;

  // Soft studio drop shadow cast by the Picture Frame onto the envelope & loading screen backdrop
  if (zoomU < 0.72 && inCard < 0.999) {
    vec2 shFp = invR * (p - (picPos + vec2(0.018, -0.024))) / picScale;
    float dSh = sdRoundBox(shFp, outerHalf, 0.015);
    if (dSh < 0.020) {
      float shA = aaFill(dSh, 0.020) * (1.0 - inCard) * 0.24 * (1.0 - zoomU * 1.32) * pocketMask;
      outCol = compositeOver(outCol, COL_SHADOW, shA);
    }
  }

  // Inside the Picture Frame's inner photo window, clear the underlying envelope back wall
  // so the whole 3D bedroom moving inside the picture frame is immediately visible!
  if (inWin > 0.001) {
    outCol *= (1.0 - inWin);
    if (dWinInner < 0.0) {
      float rimSh = exp(dWinInner * 38.0 * picScale) * 0.24 * (1.0 - smoothstep(0.84, 0.96, zoomU));
      outCol = compositeOver(outCol, COL_SHADOW, rimSh * inWin);
      // Subtle diagonal glass reflection sheen moving across the photo window as the frame rises
      if (zoomU < 0.995) {
        vec2 lp = fp - winCenter;
        float sheen = exp(-sq((lp.x * 0.78 - lp.y * 0.62 + (0.14 - devU * 0.28)) / 0.055));
        outCol = compositeOver(outCol, COL_CREAM, sheen * 0.11 * (1.0 - zoomU) * inWin);
      }
    }
  }

  // Picture Frame Paper Mat Border + Gilded Brass Photo-Corner Mounts + Studio Chin Seal
  float borderMask = inCard * (1.0 - inWin);
  if (borderMask > 0.001) {
    vec3 paperCol = mix(COL_CREAM, COL_SUNLIT, smoothstep(-0.34, 0.34, fp.y) * 0.58);
    // Outer champagne-gold hairline frame rule inset 0.011 from the card edge
    float outerFillet = aaStroke(dCardOuter + 0.011, 0.0018 / picScale, pxS);
    paperCol = mix(paperCol, COL_GOLD, outerFillet * 0.72);

    // Recessed French-lavender & gold inner gallery bevel lip around the photo window
    if (dWinInner < 0.016) {
      paperCol = mix(paperCol, COL_LAVENDER, (1.0 - smoothstep(0.0, 0.014, dWinInner)) * 0.42);
      float innerFillet = aaStroke(dWinInner - 0.009, 0.0018 / picScale, pxS);
      paperCol = mix(paperCol, COL_GOLD, innerFillet * 0.82);
    }

    // 4 Gilded Brushed-Brass Photo-Corner Mounts with cel-ink outlines & rivet studs
    vec2 cSym = abs(fp - winCenter) - (winHalf + vec2(0.005));
    float dCorner = max(max(cSym.x, cSym.y), -(cSym.x + cSym.y + 0.052));
    if (dCorner < 0.004 + pxS) {
      float cornerFill = aaFill(dCorner, pxS);
      vec3 cornerGrad = mix(COL_BRASS_DK, COL_GOLD, smoothstep(-0.04, 0.01, cSym.x + cSym.y));
      paperCol = mix(paperCol, cornerGrad, cornerFill);
      paperCol = mix(paperCol, COL_INK, aaStroke(dCorner, 0.0022 / picScale, pxS));
      float dCornerRivet = sdCircle(cSym + vec2(0.012, 0.012), 0.0038);
      paperCol = mix(paperCol, COL_BERRY, aaFill(dCornerRivet, pxS) * cornerFill);
    }

    // Bottom Polaroid Chin: Calligraphic signature flourish + miniature crimson wax stamp + gold pips
    vec2 chinP = fp - vec2(0.0, -outerHalf.y + 0.044);
    if (abs(chinP.y) < 0.026 && abs(chinP.x) < 0.165) {
      float sigWave = sin(chinP.x * 54.0) * 0.0035 * smoothstep(-0.15, 0.06, chinP.x);
      float dSig1 = sdCapsule(chinP - vec2(0.0, sigWave), vec2(-0.145, -0.002), vec2(0.045, 0.004), 0.0032);
      float dSig2 = sdCapsule(chinP, vec2(-0.095, -0.013), vec2(0.015, -0.011), 0.0020);
      float dSealRosette = sdCircle(chinP - vec2(0.108, 0.0), 0.012);
      float dSealCore    = dSealRosette + 0.0050;
      float dPipGold     = sdCircle(chinP - vec2(0.142, 0.0), 0.0060);

      paperCol = mix(paperCol, COL_INK, aaFill(dSig1, pxS) * 0.56);
      paperCol = mix(paperCol, COL_INK, aaFill(dSig2, pxS) * 0.34);
      paperCol = mix(paperCol, COL_BERRY, aaFill(dSealRosette, pxS) * 0.92);
      paperCol = mix(paperCol, COL_GOLD, aaFill(dSealCore, pxS));
      paperCol = mix(paperCol, COL_INK, aaStroke(dSealRosette, 0.0018 / picScale, pxS));
      paperCol = mix(paperCol, COL_GOLD, aaFill(dPipGold, pxS));
      paperCol = mix(paperCol, COL_INK, aaStroke(dPipGold, 0.0016 / picScale, pxS));
    }

    outCol = compositeOver(outCol, paperCol, borderMask);
  }

  if (abs(dCardOuter) < 0.005 + pxS) {
    outCol = compositeOver(outCol, COL_INK, aaStroke(dCardOuter, 0.0036 / picScale, pxS) * pocketMask);
  }
  if (abs(dWinInner) < 0.005 + pxS) {
    outCol = compositeOver(outCol, COL_INK, aaStroke(dWinInner, 0.0032 / picScale, pxS) * pocketMask);
  }

  // Only draw opaque instant-film emulsion in standalone thumbnail preview mode (uTransparentBg <= 0.5)
  if (uTransparentBg <= 0.5 && inWin > 0.001) {
    float chemCoord  = dot(fp - winCenter, vec2(0.72, 0.69));
    float chemRipple = sin(dot(fp, vec2(-0.69, 0.72)) * 22.0) * 0.015;
    float dChem      = (chemCoord + chemRipple) - mix(-0.42, 0.44, devU);
    vec4 emul = evalPictureEmulsion(fp - winCenter, dChem, inWin, 0.08 - devU * 0.24);
    if (emul.a > 0.001) {
      outCol = compositeOver(outCol, emul.rgb, emul.a);
    }
  }
}
`;

// ============================================================================
// PRESET 1 (#224): 2D CEL-SHADED WAX-SEALED ENVELOPE SLIDE-IN & POLAROID RISE
// ============================================================================
const PRESET_1_QUAD_FS = `${COMMON_HEADER}

void main() {
  float t = clamp(uProgress, 0.0, 1.0);
  if (t <= 0.001) {
    fragColor = (uTransparentBg > 0.5) ? vec4(0.0) : vec4(evalRestBackdrop(vUv, uAspect), 1.0);
    return;
  }
  if (t >= 0.985) {
    fragColor = vec4(0.0);
    return;
  }

  float px = 0.0022;
  float hw = 0.5 * uAspect;

  // Beat 1: Mail slides from bottom to center (0.01 -> 0.18)
  // Beat 2: Envelope opens at center (0.16 -> 0.29)
  // Beat 3: Envelope moves down a bit while Picture Frame moves up to center (0.24 -> 0.47)
  // Beat 4: Centered Picture Frame & 3D scene zoom together to full screen (0.53 -> 0.96)
  float envSlideU = easeOutQuart((t - 0.01) / 0.17);
  float flapOpenU = easeInOutCubic((t - 0.16) / 0.13);
  float envDownU  = easeInOutCubic((t - 0.24) / 0.22);
  float picRiseU  = easeOutBack(clamp((t - 0.24) / 0.23, 0.0, 1.0));
  float devU      = easeInOutCubic((t - 0.27) / 0.24);
  float envDropU  = easeInOutCubic((t - 0.52) / 0.23);
  float zoomU     = easeInOutQuart((t - 0.53) / 0.43);

  // Picture Frame dimensions (fits 100% inside the closed envelope when picRiseU == 0!)
  vec2 picHalf   = vec2(0.280, 0.212);
  vec2 winCenter = vec2(0.0, 0.026);
  vec2 winHalf   = vec2(0.240, 0.140);
  float targetScale = max((hw + 0.12) / winHalf.x, (0.5 + 0.12) / winHalf.y);
  float picScale    = mix(1.0, targetScale, zoomU);

  float sceneScale0  = min(0.92, max((winHalf.x + 0.014) / hw, (winHalf.y + 0.014) / 0.5));
  float fullPicScale = 1.0 / sceneScale0;
  float zoomUFull    = clamp((fullPicScale - 1.0) / max(0.001, targetScale - 1.0), 0.15, 1.0);
  float centerU      = smoothstep(0.0, zoomUFull, zoomU);

  vec2 mouseOff = (uMouse - 0.5) * vec2(uAspect, 1.0) * 0.015 * sin(t * PI) * (1.0 - centerU);
  vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0) - mouseOff;

  // Envelope dimensions & position
  vec2 envHalf   = vec2(0.335, 0.228);
  vec2 envStart  = vec2(0.0, -0.78);
  vec2 envCenter = vec2(0.0, 0.0);
  vec2 envPos    = mix(envStart, envCenter, envSlideU) + vec2(0.0, -envDownU * 0.275 - envDropU * 0.70);
  float envTilt  = mix(-0.05, 0.0, envSlideU);

  // Picture Frame position
  vec2 picTucked = envPos + vec2(0.0, -0.010);
  vec2 picRisen  = vec2(0.0, 0.052);
  vec2 picPos    = mix(mix(picTucked, picRisen, picRiseU), -winCenter * picScale, centerU);
  float picTilt  = mix(envTilt, 0.018 * sin(picRiseU * PI), picRiseU) * (1.0 - centerU);

  mat2 invPicR = rot2D(-picTilt);
  vec2 fp = invPicR * (p - picPos) / picScale;
  mat2 invEnvR = rot2D(-envTilt);
  vec2 ep = invEnvR * (p - envPos);
  float envVis = 1.0 - smoothstep(0.71, 0.79, t);

  // Fast screen-space AABB reject when pixel is outside both the envelope and the picture frame
  bool inEnvBounds = (envVis > 0.005) &&
    (abs(ep.x) <= envHalf.x + 0.060) &&
    (ep.y >= -envHalf.y - 0.060) &&
    (ep.y <= envHalf.y + 0.245);
  bool inPicBounds = (t >= 0.22) &&
    (abs(fp.x) <= picHalf.x + 0.055) &&
    (abs(fp.y) <= picHalf.y + 0.055);

  if (!inEnvBounds && !inPicBounds) {
    fragColor = (uTransparentBg > 0.5) ? vec4(0.0) : vec4(evalRestBackdrop(vUv, uAspect), 1.0);
    return;
  }

  float dCardOuter = inPicBounds ? sdRoundBox(fp, picHalf, 0.015) : 1.0;
  float dWinInner  = inPicBounds ? sdRoundBox(fp - winCenter, winHalf, 0.006) : 1.0;

  // Fast GPU early-out when deep inside the transparent picture window during zoom
  if (t > 0.62 && dWinInner < -0.04 / picScale && (uTransparentBg > 0.5 || devU >= 0.99)) {
    fragColor = vec4(0.0);
    return;
  }

  // When uTransparentBg > 0.5 (live LoaderOverlay mode), keep background transparent so
  // #loading-ui (<LoaderDoodles /> + radial blush loading screen background) remains 100% visible!
  vec4 outCol = (uTransparentBg > 0.5)
    ? vec4(0.0)
    : vec4(evalRestBackdrop(vUv, uAspect), 1.0);

  float clipBottomY = (envVis > 0.05 && zoomU < 0.25) ? (envPos.y - envHalf.y + 0.014) : -99.0;
  // If the emerging Polaroid picture frame completely covers this pixel (dCardOuter <= -px/picScale),
  // it will 100% overwrite the envelope back wall & open top flap behind it—skip background overdraw!
  bool occludedByPictureFrame = inPicBounds &&
    (dCardOuter <= -px / picScale) &&
    (p.y >= clipBottomY + 0.004);

  float dEnvBox = inEnvBounds ? sdRoundBox(ep, envHalf, 0.015) : 1.0;
  float flapScaleY = cos(flapOpenU * PI);

  if (inEnvBounds && !occludedByPictureFrame) {
    // 1. Envelope soft studio drop shadow cast onto the loading screen background & doodles
    if (dEnvBox > -px) {
      vec2 envShP = invEnvR * (p - (envPos + vec2(0.018, -0.024)));
      float dEnvSh = sdRoundBox(envShP, envHalf, 0.018);
      if (dEnvSh < 0.022) {
        float envShA = aaFill(dEnvSh, 0.022) * (1.0 - aaFill(dEnvBox, px)) * 0.24 * envVis;
        outCol = compositeOver(outCol, COL_SHADOW, envShA);
      }
    }

    // 2. Envelope Back Pocket Interior + Open Top Flap (drawn BEHIND the emerging Picture Frame!)
    if (flapScaleY < 0.0 && ep.y > envHalf.y - 0.028) {
      float openH = -flapScaleY * 0.215;
      vec2 tipP = vec2(0.0, envHalf.y + openH - 0.016);
      float dOpenFlap = sdTriangle(
        ep,
        vec2(-envHalf.x + 0.014, envHalf.y - 0.006),
        vec2( envHalf.x - 0.014, envHalf.y - 0.006),
        tipP
      ) - 0.016;
      if (dOpenFlap < 0.020) {
        outCol = compositeOver(outCol, COL_SHADOW, aaFill(dOpenFlap - 0.006, 0.016) * (1.0 - aaFill(dOpenFlap, px)) * 0.16 * envVis);

        // Warm rose-blush & gold-pinstripe interior envelope lining on the open top flap
        float stripe = sin((ep.x + ep.y) * 64.0) * 0.5 + 0.5;
        vec3 liningCol = mix(COL_SUNLIT, COL_ROSE, 0.48 + 0.22 * stripe);
        liningCol = mix(liningCol, COL_GOLD, aaStroke(dOpenFlap + 0.014, 0.0024, px) * 0.90);
        outCol = celShape(outCol, dOpenFlap, liningCol, 0.0034, px);
      }
    }

    // Back wall of the envelope pocket (visible inside the V-throat opening behind the Picture Frame)
    if (dEnvBox < 0.012) {
      float stripe = sin((ep.x + ep.y) * 64.0) * 0.5 + 0.5;
      vec3 innerBack = mix(COL_ROSE, COL_LAVENDER, 0.38 + 0.22 * stripe);
      innerBack = mix(innerBack, COL_SHADOW, smoothstep(envHalf.y + 0.02, -0.06, ep.y) * 0.26);
      outCol = compositeOver(outCol, innerBack, aaFill(dEnvBox, px));
      outCol = compositeOver(outCol, COL_INK, aaStroke(dEnvBox, 0.0034, px));
    }
  }

  // 3. MIDDLE LAYER: The Polaroid Picture Frame emerging upward out of the envelope pocket
  if (inPicBounds) {
    drawEmergingPictureFrame(
      outCol, p, fp, picPos, invPicR, picScale,
      picHalf, winCenter, winHalf,
      devU, zoomU, px, clipBottomY,
      dCardOuter, dWinInner
    );
  }

  // 4. FOREGROUND LAYER: Authentic 4-Flap Stationery Envelope Front (Side Wings, Rounded Bottom Flap & Top Flap)
  if (inEnvBounds && zoomU < 0.52 && dEnvBox < 0.055) {
    float frontAlpha = (1.0 - smoothstep(0.32, 0.50, zoomU)) * envVis;

    if (dEnvBox < 0.018) {
      // Straight diagonal V-throat pocket opening formed by the left & right side wing flaps
      float wingSlopeY = mix(envHalf.y - 0.142, envHalf.y - 0.003, min(1.0, abs(ep.x) / envHalf.x));
      float dSideWings = max(dEnvBox, ep.y - wingSlopeY);

      // Smoothly rounded overlapping bottom envelope flap
      float dBotFlapRaw = sdTriangle(
        ep,
        vec2(-envHalf.x - 0.014, -envHalf.y - 0.008),
        vec2( envHalf.x + 0.014, -envHalf.y - 0.008),
        vec2(0.0, envHalf.y - 0.115)
      ) - 0.022;
      float dBotFlap = max(dEnvBox, dBotFlapRaw);
      float dFrontPocket = min(dSideWings, dBotFlap);

      if (dFrontPocket < 0.018) {
        // Soft pocket cast shadow onto the emerging Picture Frame right above the V-throat lip
        float throatSh = exp(-max(0.0, (ep.y - wingSlopeY)) * 60.0) * aaFill(dEnvBox, px) * (1.0 - aaFill(dFrontPocket, px));
        outCol = compositeOver(outCol, COL_SHADOW, throatSh * 0.22 * frontAlpha);

        // Left & Right side wing flaps cut from warm ivory-cream stationery cardstock
        float sideTone = smoothstep(-envHalf.x, envHalf.x, ep.x) * 0.16 + smoothstep(-envHalf.y, envHalf.y, ep.y) * 0.34;
        vec3 wingCol = mix(COL_SUNLIT, COL_CREAM, 0.46 + sideTone);

        // Gold-foil inset rule parallel to the left & right side wing V-throat edges
        float wingGold = aaStroke(ep.y - wingSlopeY + 0.013, 0.0020, px);
        wingCol = mix(wingCol, COL_GOLD, wingGold * 0.84);

        // Cast shadow from the overlapping bottom flap onto the side wings beneath it
        float botCastSh = aaFill(dBotFlapRaw - 0.010, 0.014) * (1.0 - aaFill(dBotFlapRaw, px));
        wingCol = mix(wingCol, COL_SHADOW, botCastSh * 0.17);

        // Overlapping rounded bottom flap in warm sunlit ivory-cream with inset champagne-gold foil rule
        vec3 botCol = mix(COL_SUNLIT, COL_CREAM, smoothstep(-envHalf.y, 0.12, ep.y) * 0.78);
        float botGoldRule = aaStroke(dBotFlapRaw + 0.014, 0.0022, px) * step(-envHalf.y + 0.014, ep.y);
        botCol = mix(botCol, COL_GOLD, botGoldRule * 0.88);

        // Delicate embossed gold & berry stationery footer rule along the lower base of the envelope
        if (ep.y < -envHalf.y + 0.038) {
          float baseLine1 = aaStroke(ep.y - (-envHalf.y + 0.022), 0.0018, px) * smoothstep(envHalf.x - 0.04, envHalf.x - 0.09, abs(ep.x));
          float baseDiamond = aaFill(abs(ep.x) * 1.2 + abs(ep.y - (-envHalf.y + 0.022)) * 1.2 - 0.008, px);
          botCol = mix(botCol, COL_GOLD, baseLine1 * 0.85);
          botCol = mix(botCol, COL_BERRY, baseDiamond * 0.75);
        }

        // Composite bottom flap over side wings with crisp cel-ink fold seam
        float inBot = aaFill(dBotFlapRaw, px);
        vec3 pocketCol = mix(wingCol, botCol, inBot);
        float botInkSeam = aaStroke(dBotFlapRaw, 0.0028, px) * step(-envHalf.y + 0.006, ep.y);
        pocketCol = mix(pocketCol, COL_INK, botInkSeam * 0.88);

        outCol = compositeOver(outCol, pocketCol, aaFill(dFrontPocket, px) * frontAlpha);
        outCol = compositeOver(outCol, COL_INK, aaStroke(dFrontPocket, 0.0036, px) * frontAlpha);
      }
    }

    // Closed Top Flap + Embossed Crimson-Berry & Gold Wax Signet Seal (while flapScaleY >= 0)
    if (flapScaleY >= 0.0) {
      float closedH = max(0.010, flapScaleY * 0.245);
      if (dEnvBox < 0.018 && ep.y > envHalf.y - closedH - 0.028) {
        vec2 flapTip = vec2(0.0, envHalf.y - closedH + 0.014);
        float dClosedFlap = max(
          dEnvBox,
          sdTriangle(
            ep,
            vec2(-envHalf.x - 0.014, envHalf.y + 0.008),
            vec2( envHalf.x + 0.014, envHalf.y + 0.008),
            flapTip
          ) - 0.020
        );
        if (dClosedFlap < 0.018) {
          outCol = compositeOver(outCol, COL_SHADOW, aaFill(dClosedFlap - 0.010, 0.016) * (1.0 - aaFill(dClosedFlap, px)) * 0.22 * frontAlpha);
          vec3 flapCol = mix(COL_CREAM, COL_SUNLIT, (1.0 - flapScaleY) * 0.45 + smoothstep(envHalf.y, envHalf.y - 0.24, ep.y) * 0.25);
          float topGoldRule = aaStroke(dClosedFlap + 0.014, 0.0022, px) * step(ep.y, envHalf.y - 0.012);
          flapCol = mix(flapCol, COL_GOLD, topGoldRule * 0.88);
          outCol = compositeOver(outCol, flapCol, aaFill(dClosedFlap, px) * frontAlpha);
          outCol = compositeOver(outCol, COL_INK, aaStroke(dClosedFlap, 0.0035, px) * frontAlpha);
        }
      }

      // Embossed Crimson & Gold Wax Signet Seal at the rounded top flap apex
      float sealR = 0.045 * (1.0 - smoothstep(0.35, 0.65, flapOpenU));
      if (sealR > 0.003) {
        vec2 sealCenter = vec2(0.0, envHalf.y - closedH - 0.002);
        vec2 sealDelta = ep - sealCenter;
        if (abs(sealDelta.x) < sealR + 0.018 && abs(sealDelta.y) < sealR + 0.018) {
          float sealTurn = smoothstep(0.11, 0.20, t) * 0.38;
          vec2 sealP = rot2D(sealTurn) * sealDelta;
          float dSealSh = length(sealDelta - vec2(0.005, -0.007)) - sealR;
          outCol = compositeOver(outCol, COL_SHADOW, aaFill(dSealSh, 0.008) * 0.24 * frontAlpha);

          // Organic pressed-wax outer rim (gentle 8-wave molten wax edge)
          float sealLen = length(sealP);
          float waxWave = sin(atan(sealP.y, sealP.x) * 8.0) * 0.0018;
          float dSeal = sealLen - sealR + waxWave;
          outCol = celShape(outCol, dSeal, COL_BERRY, 0.0034, px);
          outCol = celShape(outCol, sealLen - sealR * 0.70, COL_GOLD, 0.0020, px);
          outCol = compositeOver(outCol, COL_BERRY, aaFill(sealLen - sealR * 0.50, px));
          outCol = compositeOver(outCol, COL_GOLD, aaFill(sdStar4(sealP, sealR * 0.34), px));
        }
      }
    }
  }

  fragColor = outCol * (1.0 - smoothstep(0.94, 0.985, t));
}
`;

// ============================================================================
// PARTICLE PASS: DISABLED (CLEAN STATIONERY REVEAL WITH NO SPRINKLE CONFETTI)
// ============================================================================
const BESPOKE_PARTICLE_VS = `#version 300 es
precision highp float;

uniform float uProgress;
uniform float uTime;
uniform float uAspect;
uniform float uPresetId;

out vec2 vLocal;
out float vAlpha;
out float vType;
out float vHue;

void main() {
  gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
  vLocal = vec2(0.0);
  vAlpha = 0.0;
  vType = 0.0;
  vHue = 0.0;
}
`;

const BESPOKE_PARTICLE_FS = `#version 300 es
precision highp float;

in vec2 vLocal;
in float vAlpha;
in float vType;
in float vHue;

out vec4 fragColor;

void main() {
  discard;
}
`;

export const REVEAL_PRESETS: RevealPreset[] = [
  {
    id: 1,
    name: '2D Cel-Shaded Wax-Sealed Envelope Slide-In & Polaroid Frame Rise',
    quadFs: PRESET_1_QUAD_FS,
    particleVs: BESPOKE_PARTICLE_VS,
    particleFs: BESPOKE_PARTICLE_FS,
    hasParticles: false,
  },
];

export function getRevealPresetById(id: number): RevealPreset {
  return REVEAL_PRESETS.find((preset) => preset.id === id) ?? REVEAL_PRESETS[0];
}
