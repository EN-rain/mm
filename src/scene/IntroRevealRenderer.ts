import { acquireWebGLContext } from './webglBackend';

const VERTEX_SHADER = `#version 300 es
in vec2 aPosition;
out vec2 vUv;

void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

/**
 * Custom WebGL 2 "Anime Wind-Swept Cel-Parting & 3D Sakura Petal Storm" Reveal Shader
 *
 * Designed specifically around Mita's Bedroom cel-shaded pastel-blush aesthetic (#f6d8e2,
 * #ffeef0, #e2b4c4, #5a3454 anime outlines, #d97789 rose-berry accents, #fff1dc afternoon sun):
 * - At rest (uProgress = 0): Seamless sunlit pastel-blush backdrop with zero seams.
 * - During reveal (0 -> 1): A diagonal S-curved gust sweeps from lower-left to upper-right,
 *   parting the backdrop into two billowing cel-shaded anime cloud curtains trimmed with
 *   #5a3454 ink contours, sunlit cream rims, and rose-berry bands while luminous breeze
 *   streamlines, afternoon sunbeams, kirakira glints, and 48 true-3D tumbling notched sakura
 *   petals across 3 parallax depth tiers fly past the camera over the live 3D bedroom.
 */
const FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform float uProgress;
uniform float uAspect;
uniform float uTime;
uniform vec2 uMouse;

in vec2 vUv;
out vec4 outColor;

const float PI = 3.14159265359;
const float TAU = 6.28318530718;

float hash11(float n) {
  n = fract(n * 0.1031);
  n *= n + 33.33;
  n *= n + n;
  return fract(n);
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = rot * p * 2.04 + vec2(7.3, 4.1);
    a *= 0.50;
  }
  return v;
}

mat2 rot2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

vec4 premult(vec3 rgb, float a) {
  float ca = clamp(a, 0.0, 1.0);
  return vec4(clamp(rgb, 0.0, 1.0) * ca, ca);
}

vec4 over(vec4 fg, vec4 bg) {
  return fg + bg * (1.0 - fg.a);
}

// Anatomical anime cherry-blossom petal SDF in local space y in [-0.52, +0.50]
// Features tapered stem base, lush rounded upper shoulders, and iconic V-notch at tip.
float sakuraSDF(vec2 q) {
  q.x = abs(q.x);
  float t = clamp((q.y + 0.52) / 1.02, 0.0, 1.0);
  float width = 0.43 * pow(sin(t * PI), 0.72) * (0.56 + 0.54 * smoothstep(0.0, 0.65, t));

  // Delicate sakura tip cleft
  float notch = 0.175 * exp(-pow(q.x / 0.112, 2.0));
  float dSide = q.x - width;
  float dTop = q.y - (0.50 - notch);
  float dBot = -0.52 - q.y;
  float dCap = max(dTop, dBot);

  // Smooth rounded union at the twin upper lobes
  float k = 0.085;
  float h = max(k - abs(dSide - dCap), 0.0) / k;
  return max(dSide, dCap) + h * h * k * 0.25;
}

// Crisp 4-point anime kirakira light glints & soft sunlit dust motes
float kirakiraGlints(vec2 coord, float scale, float time) {
  vec2 g = coord * scale;
  vec2 id = floor(g);
  vec2 f = fract(g) - 0.5;

  float rnd = hash21(id);
  if (rnd < 0.78) return 0.0;

  vec2 jitter = vec2(hash21(id + 17.3), hash21(id + 41.7)) - 0.5;
  vec2 drift = vec2(
    sin(time * 1.4 + rnd * TAU) * 0.12,
    cos(time * 1.1 + rnd * 9.3) * 0.12
  );
  vec2 d = f - jitter * 0.46 - drift;
  float rad = length(d);
  if (rad > 0.34) return 0.0;

  float pulse = 0.45 + 0.55 * sin(time * 4.2 + rnd * 23.0);
  float softCore = exp(-rad * 14.0);
  // 4-point diamond star glint
  float starH = exp(-abs(d.y) * 52.0) * exp(-abs(d.x) * 11.0);
  float starV = exp(-abs(d.x) * 52.0) * exp(-abs(d.y) * 11.0);
  float star = (starH + starV) * 0.65 + softCore * 0.85;
  return clamp(star * pulse, 0.0, 1.0);
}

// Evaluate one individual free-flying 3D tumbling sakura petal
vec4 evalSakuraPetal(
  int idx,
  int tier,
  vec2 p,
  float rawP,
  float time,
  float maxAlong,
  float maxPerp,
  vec2 windDir,
  vec2 perpDir,
  float mouseSway,
  vec3 sun3D,
  float pxSize
) {
  float fi = float(idx) + 1.0;
  float h0 = hash11(fi * 1.37 + 0.19);
  float h1 = hash11(fi * 2.91 + 1.73);
  float h2 = hash11(fi * 4.53 + 3.11);
  float h3 = hash11(fi * 6.17 + 5.29);
  float h4 = hash11(fi * 8.41 + 7.63);
  float h5 = hash11(fi * 11.13 + 9.47);

  // Staggered timing: petals sweep cleanly across and finish before rawP = 0.96
  float pStart;
  float pDur;
  float size;
  float dofSoft;
  if (tier == 0) {
    // Far/trailing flurry emerging behind the parting gust
    pStart = 0.05 + h0 * 0.30;
    pDur = 0.54 + h1 * 0.08;
    size = mix(0.032, 0.056, h2);
    dofSoft = 1.25;
  } else if (tier == 1) {
    // Hero midground 3D tumbling sakura petals
    pStart = 0.03 + h0 * 0.33;
    pDur = 0.50 + h1 * 0.10;
    size = mix(0.062, 0.118, h2);
    dofSoft = 1.15;
  } else {
    // Dramatic huge foreground close-up bokeh petals whooshing past the camera
    pStart = 0.11 + h0 * 0.34;
    pDur = 0.42 + h1 * 0.09;
    size = mix(0.150, 0.245, h2);
    dofSoft = 3.6;
  }

  float pt = (rawP - pStart) / pDur;
  if (pt <= 0.001 || pt >= 0.999) return vec4(0.0);

  // Smooth aerodynamic breeze acceleration curve
  float travel = pt * pt * (2.4 - 1.4 * pt);
  travel = mix(pt, travel, 0.42);

  // Sweep from lower-left off-screen across to upper-right off-screen along windDir
  float margin = size * 1.55;
  float alongPos = mix(-maxAlong - margin, maxAlong + margin, travel);

  // Distribute lanes organically across the wind channel with S-curve aerodynamic lift
  float lane = (h3 * 2.0 - 1.0) * maxPerp * (tier == 2 ? 0.86 : 0.96);
  float flutterFreq = 4.5 + h4 * 4.0;
  float sway =
    0.13 * sin(alongPos * 2.2 - rawP * 2.8) +
    0.085 * sin(pt * flutterFreq + h5 * TAU) +
    mouseSway * (tier == 2 ? 1.5 : 0.9);

  vec2 center = windDir * alongPos + perpDir * (lane + sway);

  // Fast tight bounding-circle early-out (keeps 48 petals locked at 120+ FPS)
  vec2 d = p - center;
  float boundR = size * 0.70;
  if (dot(d, d) > boundR * boundR) return vec4(0.0);

  // True 3D tumbling Euler angles (yaw spin + pitch flip + roll twist)
  float spinDir = h0 > 0.5 ? 1.0 : -1.0;
  float rotZ = h1 * TAU + pt * (2.8 + h4 * 3.6) * spinDir + time * 0.45 * spinDir;
  float tiltX = h2 * TAU + pt * (4.4 + h5 * 4.8);
  float tiltY = h3 * TAU + pt * (3.2 + h0 * 4.2);

  float cX = cos(tiltX);
  float sX = sin(tiltX);
  float cY = cos(tiltY);
  float sY = sin(tiltY);

  // Smooth non-zero minimum foreshortening represents natural 3D petal cupping (zero thin-edge artifacts)
  float scX = (cX >= 0.0 ? 1.0 : -1.0) * max(abs(cX), 0.19);
  float scY = (cY >= 0.0 ? 1.0 : -1.0) * max(abs(cY), 0.19);

  vec2 dr = rot2(-rotZ) * d / size;
  vec2 q = vec2(dr.x / scX, dr.y / scY);

  // Subtle organic 3D parabolic cup curvature along the petal width
  q.y += 0.15 * sY * (q.x * q.x - 0.14);

  float sd = sakuraSDF(q);

  // Analytical screen-space anti-aliasing (zero fwidth-inside-loop artifacts!)
  float foreshorten = max(min(abs(scX), abs(scY)), 0.19);
  float aa = max((pxSize * dofSoft) / max(size * foreshorten, 0.014), 0.010);

  float fillMask = 1.0 - smoothstep(-aa, aa, sd);
  if (fillMask <= 0.002) return vec4(0.0);

  // True 3D surface normal & front/back facing check
  float facing = cX * cY;
  vec3 N = normalize(vec3(sY * 0.78, sX * 0.78, facing));
  if (N.z < 0.0) N = -N;

  float diff = clamp(dot(N, sun3D) * 0.58 + 0.48, 0.0, 1.0);
  vec3 H = normalize(sun3D + vec3(0.0, 0.0, 1.0));
  float spec = pow(max(dot(N, H), 0.0), 14.0);

  // Exact Mita's Bedroom & HUD sakura palette
  vec3 petalTipCream = vec3(1.000, 0.960, 0.968); // sunlit cream-blush tip
  vec3 petalMidBlush = vec3(0.969, 0.835, 0.878); // #f6d8e2 bedroom blush
  vec3 petalBaseRose = vec3(0.867, 0.490, 0.569); // #dd7d91 rose-berry base
  vec3 petalDeepRose = vec3(0.733, 0.306, 0.408); // #bb4e68 HUD crimson-rose
  vec3 underMauve    = vec3(0.843, 0.675, 0.745); // dusty mauve-pink underside
  vec3 sunCream      = vec3(1.000, 0.945, 0.863); // #fff1dc afternoon sun
  vec3 inkPlum       = vec3(0.353, 0.204, 0.329); // #5a3454 anime cel-ink outline

  // Natural botanical gradient from deep rose stem base to luminous cream-blush lobes
  float gradY = clamp((q.y + 0.52) / 1.02, 0.0, 1.0);
  vec3 frontCol = mix(
    mix(petalBaseRose, petalDeepRose, h4 * 0.42),
    petalMidBlush,
    smoothstep(0.04, 0.55, gradY)
  );
  frontCol = mix(frontCol, petalTipCream, smoothstep(0.50, 0.96, gradY) * 0.86);

  // Delicate center crease vein shading
  float vein = exp(-abs(q.x) * 16.0) * (1.0 - smoothstep(0.0, 0.78, gradY));
  frontCol = mix(frontCol, petalBaseRose, vein * 0.22);

  // Underside takes on a warm dusty-mauve anime cel tint when flipped in 3D
  vec3 backCol = mix(petalBaseRose * 0.92, underMauve, smoothstep(0.08, 0.82, gradY));
  vec3 petalCol = facing >= 0.0 ? frontCol : backCol;

  // Stepped cel-inspired afternoon sunlight + warm specular catchlight
  float celLit = mix(diff, smoothstep(0.30, 0.78, diff), 0.55);
  petalCol = mix(petalCol * vec3(0.88, 0.78, 0.84), petalCol * 1.06, celLit);
  petalCol = mix(petalCol, sunCream, spec * 0.58);

  // Crisp #5a3454 anime cel-ink contour (softer on huge shallow-DOF foreground lens petals)
  float outlineWidth = tier == 2 ? 0.036 : 0.056;
  float outlineBand =
    smoothstep(-outlineWidth - aa, -outlineWidth + aa, sd) *
    (1.0 - smoothstep(-aa, aa, sd));
  float outlineStrength = tier == 2 ? 0.36 : (tier == 1 ? 0.72 : 0.58);
  petalCol = mix(petalCol, inkPlum, outlineBand * outlineStrength);

  // Gentle fade on entry/exit + translucent delicacy on huge foreground bokeh petals
  float lifeEnv = smoothstep(0.0, 0.09, pt) * (1.0 - smoothstep(0.88, 1.0, pt));
  float baseAlpha = tier == 2 ? 0.84 : (tier == 1 ? 0.97 : 0.90);

  return premult(petalCol, fillMask * lifeEnv * baseAlpha);
}

void main() {
  vec2 uv = vUv;
  float rawP = clamp(uProgress, 0.0, 1.0);

  // Aspect-corrected centered coordinates
  vec2 p = (uv - 0.5) * vec2(uAspect, 1.0);
  // Compute pixel scale OUTSIDE all loops and branches for crisp artifact-free AA
  float pxSize = max(fwidth(p.y), 0.0009);

  // Diagonal afternoon gust axis (lower-left -> upper-right)
  vec2 windDir = normalize(vec2(0.84, 0.54));
  vec2 perpDir = vec2(-windDir.y, windDir.x);

  float sAlong = dot(p, windDir);
  float sAcross = dot(p, perpDir);

  float maxAlong = 0.5 * (uAspect * abs(windDir.x) + abs(windDir.y));
  float maxPerp = 0.5 * (uAspect * abs(perpDir.x) + abs(perpDir.y));

  float mouseSway = (clamp(uMouse.y, 0.0, 1.0) - 0.5) * 0.11;
  float mouseSunX = (clamp(uMouse.x, 0.0, 1.0) - 0.5) * 0.18;

  // =========================================================================
  // EXACT 3D BEDROOM & HUD PALETTE
  // =========================================================================
  vec3 roomBlushPink  = vec3(0.965, 0.847, 0.886); // #f6d8e2 (scene.background)
  vec3 hemiSkyCream   = vec3(1.000, 0.933, 0.941); // #ffeef0 (hemiLight sky)
  vec3 wallDustyRose  = vec3(0.886, 0.706, 0.769); // #e2b4c4 (ambientLight / walls)
  vec3 shadowMauve    = vec3(0.415, 0.247, 0.365); // cozy mauve-plum elevation shadow
  vec3 animeInkPlum   = vec3(0.353, 0.204, 0.329); // #5a3454 (postProcess uOutlineColor)
  vec3 rosePlate      = vec3(0.851, 0.467, 0.537); // #d97789 (HUD rose-berry accent)
  vec3 crimsonBerry   = vec3(0.651, 0.227, 0.314); // #a63a50 (HUD crimson depth)
  vec3 windowSunCream = vec3(1.000, 0.945, 0.863); // #fff1dc (windowSun spotlight)
  vec3 sunWhite       = vec3(1.000, 0.984, 0.955); // #fffbf4 (peak afternoon sunlight)

  vec3 sun3D = normalize(vec3(-0.46 + mouseSunX, 0.62, 0.74));

  // Seamless sunlit pastel-blush rest canvas (zero seams at uProgress = 0!)
  float sunCorner = 1.0 - smoothstep(0.0, 1.38, length((uv - vec2(0.18, 0.84)) * vec2(uAspect * 0.70, 1.0)));
  float roomCorner = smoothstep(0.28, 1.38, length(uv - vec2(0.18, 0.84)));
  vec3 baseBackdrop = mix(roomBlushPink, hemiSkyCream, sunCorner * 0.56);
  baseBackdrop = mix(baseBackdrop, wallDustyRose, roomCorner * 0.13);

  // =========================================================================
  // 1. SWEEPING S-CURVED ANIME WIND-PARTING CEL-SHADED CLOUD CURTAINS
  // =========================================================================
  float alongN = clamp((sAlong + maxAlong) / max(2.0 * maxAlong, 0.001), 0.0, 1.0);
  float openT = clamp((rawP - alongN * 0.24) / 0.56, 0.0, 1.0);
  float openSmooth = openT * openT * (3.0 - 2.0 * openT);
  float openEase = mix(openSmooth, pow(openT, 1.65), 0.34);

  // Organic S-curved breeze spine
  float spine =
    0.13 * sin(sAlong * 2.2 - rawP * 2.8) +
    0.05 * cos(sAlong * 4.5 + uTime * 1.05) +
    mouseSway;

  // Sculpted anime-cloud billows rippling along the moving parting edge
  float nBig = fbm(vec2(sAlong * 2.1 - rawP * 1.9, sAcross * 1.85 + 2.4));
  float nFine = fbm(vec2(sAlong * 4.8 - rawP * 3.0 + nBig * 1.25, sAcross * 3.6 - 1.1));
  float billowAmp = sin(openT * PI);
  float edgeWarp = (nBig - 0.5) * 0.34 * billowAmp + (nFine - 0.5) * 0.13 * billowAmp;

  float halfGap = openEase * (maxPerp * 1.48 + 0.30);
  float coverSD = abs(sAcross - spine) + edgeWarp - halfGap;

  float edgeActive = smoothstep(0.0, 0.035, rawP) * smoothstep(0.0, 0.04, openT);
  float coverAA = pxSize * 1.45;
  float rawCoverMask = smoothstep(-coverAA, coverAA, coverSD);
  float coverMask = mix(1.0, rawCoverMask, smoothstep(0.0, 0.025, rawP));

  // Elevation shadow cast by the billowing curtains directly onto the live 3D bedroom
  float castShadow =
    (1.0 - coverMask) *
    exp(min(coverSD, 0.0) / 0.062) *
    0.27 *
    edgeActive *
    (1.0 - smoothstep(0.68, 0.84, rawP));
  vec4 roomShadowLayer = premult(shadowMauve, castShadow);

  // Multi-tier anime cel-shaded styling along the billowing parting edge
  vec3 coverRgb = baseBackdrop;

  // Gentle internal cloud-fold cel bands rippling across the retreating billows
  float foldField = nBig * 0.65 + nFine * 0.35;
  float foldHi = smoothstep(0.56, 0.61, foldField) * edgeActive;
  float foldLo = (1.0 - smoothstep(0.36, 0.42, foldField)) * edgeActive;
  float nearRim = 1.0 - smoothstep(0.04, 0.36, max(coverSD, 0.0));
  coverRgb = mix(coverRgb, hemiSkyCream, foldHi * nearRim * 0.55);
  coverRgb = mix(coverRgb, wallDustyRose, foldLo * nearRim * 0.30);

  // Stepped sunlit blush-rose cel ribbon hugging the parting lip
  float roseBand =
    smoothstep(0.018 - coverAA, 0.018 + coverAA, coverSD) *
    (1.0 - smoothstep(0.056 - coverAA, 0.056 + coverAA, coverSD)) *
    edgeActive;
  vec3 roseBandCol = mix(rosePlate, wallDustyRose, 0.35 + 0.35 * nFine);
  coverRgb = mix(coverRgb, roseBandCol, roseBand * 0.72);

  // Whisper-thin secondary #5a3454 cel seam separating rose band from blush cloud
  float innerInk =
    (1.0 - smoothstep(0.0, coverAA * 1.7, abs(coverSD - 0.056))) *
    edgeActive;
  coverRgb = mix(coverRgb, animeInkPlum, innerInk * 0.48);

  // Luminous sunlit cream highlight rim right inside the outer anime ink outline
  float sunRimBand =
    smoothstep(0.0045 - coverAA, 0.0045 + coverAA, coverSD) *
    (1.0 - smoothstep(0.020 - coverAA, 0.020 + coverAA, coverSD)) *
    edgeActive;
  coverRgb = mix(coverRgb, sunWhite, sunRimBand * 0.90);

  // Crisp #5a3454 dusty-plum anime cel-ink outer contour
  float outerInk =
    smoothstep(-coverAA, coverAA, coverSD) *
    (1.0 - smoothstep(0.0052 - coverAA, 0.0052 + coverAA, coverSD)) *
    edgeActive;
  coverRgb = mix(coverRgb, animeInkPlum, outerInk * 0.84);

  vec4 coverLayer = premult(coverRgb, coverMask);

  // =========================================================================
  // 2. VOLUMETRIC AFTERNOON SUN-HAZE & KIRAKIRA GLINTS OVER REVEALED ROOM
  // =========================================================================
  float channelFade =
    (1.0 - coverMask) *
    smoothstep(0.04, 0.22, rawP) *
    (1.0 - smoothstep(0.68, 0.92, rawP));

  float sunShaftCoord = dot(p, normalize(vec2(0.52, 0.85)));
  float shaft1 = pow(0.5 + 0.5 * sin(sunShaftCoord * 12.0 - uTime * 0.55), 2.3);
  float shaft2 = pow(0.5 + 0.5 * sin(sunShaftCoord * 21.0 + uTime * 0.35 + 1.4), 3.0);
  float sunBeamAlpha = channelFade * (0.09 + 0.14 * shaft1 + 0.10 * shaft2) * (0.65 + 0.35 * sunCorner);
  vec4 sunBeamLayer = premult(windowSunCream, clamp(sunBeamAlpha, 0.0, 0.34));

  float glintAlpha = 0.0;
  if (channelFade > 0.01) {
    vec2 glintP = p - windDir * (uTime * 0.09);
    float g1 = kirakiraGlints(glintP, 6.5, uTime);
    float g2 = kirakiraGlints(glintP * 1.4 + vec2(3.7, 2.1), 10.5, uTime * 1.25) * 0.75;
    glintAlpha = channelFade * clamp((g1 + g2) * 0.92, 0.0, 0.92);
  }
  vec4 glintLayer = premult(sunWhite, glintAlpha);

  // =========================================================================
  // 3. THREE SWEEPING LUMINOUS ANIME BREEZE-STREAMLINE RIBBONS
  // =========================================================================
  vec4 windRibbonsLayer = vec4(0.0);
  float ribbonActive = smoothstep(0.02, 0.09, rawP) * (1.0 - smoothstep(0.76, 0.89, rawP));
  if (ribbonActive > 0.002) {
    for (int r = 0; r < 3; r++) {
      float fr = float(r);
      float rDelay = fr * 0.065;
      float rHead = mix(-maxAlong * 1.25, maxAlong * 1.45, clamp((rawP - rDelay) / 0.72, 0.0, 1.0));
      float rLen = mix(1.05, 1.55, fr * 0.5);
      float rTail = rHead - rLen;

      float segT = (sAlong - rTail) / rLen;
      if (segT <= 0.001 || segT >= 0.999) continue;

      float offsetY = (fr - 1.0) * 0.24;
      float waveY =
        spine +
        offsetY +
        0.075 * sin(sAlong * (3.0 + fr * 0.9) - rawP * 4.2 + fr * 2.1);

      float dist = abs(sAcross - waveY);
      float taper = pow(sin(segT * PI), 1.35);
      float halfW = mix(0.0055, 0.012, taper) * (r == 1 ? 1.25 : 0.88);
      float rAA = pxSize * 1.5;

      float coreMask = 1.0 - smoothstep(halfW - rAA, halfW + rAA, dist);
      float glowMask = exp(-dist / max(halfW * 2.8, 0.008)) * taper * 0.34;
      float rAlpha = clamp(coreMask * 0.86 + glowMask, 0.0, 1.0) * taper * ribbonActive;

      // Cream-sunlit core with subtle rose-berry rim tint on the secondary ribbon
      vec3 rRgb = r == 2
        ? mix(rosePlate, sunWhite, 0.58 * coreMask)
        : mix(windowSunCream, sunWhite, 0.70 * coreMask);
      // Slight crisp plum edge on the main hero ribbon
      float rEdge = (1.0 - smoothstep(0.0, rAA * 1.3, abs(dist - halfW))) * coreMask;
      rRgb = mix(rRgb, crimsonBerry, rEdge * 0.28);

      windRibbonsLayer = over(premult(rRgb, rAlpha), windRibbonsLayer);
    }
  }

  // =========================================================================
  // 4. 48 TRUE-3D TUMBLING SAKURA PETALS ACROSS 3 PARALLAX DEPTH TIERS
  // =========================================================================
  vec4 farPetals = vec4(0.0);
  vec4 midPetals = vec4(0.0);
  vec4 fgPetals = vec4(0.0);

  if (rawP > 0.025 && rawP < 0.985) {
    // Tier 0: 20 distant/trailing petals swirling inside the newly revealed breeze
    if (coverMask < 0.99) {
      for (int i = 0; i < 20; i++) {
        vec4 ptCol = evalSakuraPetal(
          i, 0, p, rawP, uTime, maxAlong, maxPerp, windDir, perpDir, mouseSway, sun3D, pxSize
        );
        farPetals = over(ptCol, farPetals);
      }
    }

    // Tier 1: 18 hero midground 3D tumbling sakura petals flying across cover & room
    for (int i = 20; i < 38; i++) {
      vec4 ptCol = evalSakuraPetal(
        i, 1, p, rawP, uTime, maxAlong, maxPerp, windDir, perpDir, mouseSway, sun3D, pxSize
      );
      midPetals = over(ptCol, midPetals);
    }

    // Tier 2: 10 dramatic huge close-up foreground bokeh petals whooshing past the lens
    for (int i = 38; i < 48; i++) {
      vec4 ptCol = evalSakuraPetal(
        i, 2, p, rawP, uTime, maxAlong, maxPerp, windDir, perpDir, mouseSway, sun3D, pxSize
      );
      fgPetals = over(ptCol, fgPetals);
    }
  }

  // =========================================================================
  // BACK-TO-FRONT EXACT PREMULTIPLIED-ALPHA COMPOSITING
  // =========================================================================
  vec4 acc = roomShadowLayer;
  acc = over(sunBeamLayer, acc);
  acc = over(glintLayer, acc);
  acc = over(farPetals, acc);
  acc = over(coverLayer, acc);
  acc = over(windRibbonsLayer, acc);
  acc = over(midPetals, acc);
  acc = over(fgPetals, acc);

  float endFade = 1.0 - smoothstep(0.96, 1.0, rawP);
  outColor = acc * endFade;
}`;

export type IntroRevealRenderer = {
  draw: (progress: number, time: number) => void;
  resize: () => void;
  dispose: () => void;
};

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string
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

function requiredUniform(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  name: string
): WebGLUniformLocation {
  const location = gl.getUniformLocation(program, name);
  if (!location) throw new Error(`Missing intro reveal uniform: ${name}`);
  return location;
}

export function createIntroRevealRenderer(
  canvas: HTMLCanvasElement
): IntroRevealRenderer {
  const acquired = acquireWebGLContext(
    canvas,
    {
      alpha: true,
      premultipliedAlpha: true,
      antialias: true,
    },
    { requireWebGL2: true },
  );
  if (!acquired || !acquired.isWebGL2) {
    throw new Error('WebGL 2 is unavailable.');
  }
  const gl = acquired.gl as WebGL2RenderingContext;
  const isSoftwareGl = acquired.isSoftwareGl;

  const vertexShader = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  const program = gl.createProgram();
  if (!program) throw new Error('Unable to create intro reveal program.');

  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(
      gl.getProgramInfoLog(program) || 'Unable to link intro reveal program.'
    );
  }
  gl.useProgram(program);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW
  );
  const position = gl.getAttribLocation(program, 'aPosition');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const uProgress = requiredUniform(gl, program, 'uProgress');
  const uAspect = requiredUniform(gl, program, 'uAspect');
  const uTime = requiredUniform(gl, program, 'uTime');
  const uMouse = requiredUniform(gl, program, 'uMouse');

  gl.uniform2f(uMouse, 0.5, 0.5);

  let disposed = false;

  const handleMouseMove = (event: MouseEvent) => {
    if (disposed || gl.isContextLost()) return;
    const x = event.clientX / Math.max(window.innerWidth, 1);
    const y = 1.0 - event.clientY / Math.max(window.innerHeight, 1);
    gl.useProgram(program);
    gl.uniform2f(uMouse, x, y);
  };
  window.addEventListener('mousemove', handleMouseMove, { passive: true });

  const resize = () => {
    if (disposed || gl.isContextLost()) return;
    const dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    const cssWidth = canvas.clientWidth || window.innerWidth;
    const cssHeight = canvas.clientHeight || window.innerHeight;
    const width = Math.max(1, Math.round(cssWidth * dpr));
    const height = Math.max(1, Math.round(cssHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.useProgram(program);
    gl.uniform1f(uAspect, width / Math.max(height, 1));
  };

  const draw = (progress: number, time: number) => {
    if (disposed || gl.isContextLost()) return;
    resize();
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1f(uProgress, progress);
    gl.uniform1f(uTime, time);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    try {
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

  draw(0, 0);
  return { draw, resize, dispose };
}
