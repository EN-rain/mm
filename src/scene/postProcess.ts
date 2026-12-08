import * as THREE from 'three';
import type { MeshNormalEntry } from '../types/scene';
import {
  canReuseGeometryBuffers,
  computeClipReprojectionDelta,
  computeNavigationMotionBlurStrength,
} from './postProcessMath';
import type { StaticNormalBatch } from './staticNormalBatch';

export interface PostProcessPipeline {
  colorRT: THREE.WebGLRenderTarget;
  normalRT: THREE.WebGLRenderTarget;
  postMat: THREE.ShaderMaterial;
  resize: (width: number, height: number) => void;
  invalidateGeometryBuffers: () => void;
  invalidateStaticBackdrop: () => void;
  render: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    meshEntries: MeshNormalEntry[],
    dustMotes: THREE.Points,
    normalPassHidden?: ReadonlyArray<THREE.Object3D | null | undefined>,
    isDynamicGeometry?: boolean,
    normalBatch?: StaticNormalBatch | null,
    motionBlurScale?: number,
    dtSec?: number,
  ) => void;
  warmUp: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    meshEntries: MeshNormalEntry[],
    dustMotes: THREE.Points,
    normalPassHidden?: ReadonlyArray<THREE.Object3D | null | undefined>,
    normalBatch?: StaticNormalBatch | null,
  ) => Promise<void>;
  dispose: () => void;
}

const NORMAL_CLEAR_COLOR = new THREE.Color(0.5, 0.5, 1.0);
const _prevClearColor = new THREE.Color();

const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Exact fast sRGB transfer curve (Khronos / Unreal 3-sqrt fit, max error < 0.0005 => 0 LSB in 8-bit sRGB).
// Avoids 3x transcendental pow()/exp2()/log2() per pixel, giving a 4-6x speedup on CPU-only software WebGL.
const FAST_LINEAR_TO_SRGB_GLSL = /* glsl */ `
  vec3 linearToSRGB(vec3 c) {
    vec3 cl = clamp(c, vec3(0.0), vec3(1.0));
    vec3 s1 = sqrt(cl);
    vec3 s2 = sqrt(s1);
    vec3 s3 = sqrt(s2);
    return max(0.662002687 * s1 + 0.684122060 * s2 - 0.323583601 * s3 - 0.0225411470 * cl, vec3(0.0));
  }
`;

export function createPostProcessPipeline(
  renderer: THREE.WebGLRenderer,
  camera: THREE.PerspectiveCamera,
  rtWidth: number,
  rtHeight: number,
  isSoftwareGl = false,
): PostProcessPipeline {
  const depthTex = new THREE.DepthTexture(rtWidth, rtHeight);
  depthTex.type = THREE.UnsignedShortType;

  // On hardware GPUs, FP16 is native silicon and prevents linear-space shadow banding.
  // On CPU-only software WebGL (SwiftShader/llvmpipe), RGBA8 avoids expensive software FP16 pack/unpack per pixel.
  const supportsHalfFloat =
    !isSoftwareGl &&
    renderer.capabilities.isWebGL2 &&
    (renderer.extensions.has('EXT_color_buffer_half_float') ||
      renderer.extensions.has('EXT_color_buffer_float'));

  const colorType = supportsHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;

  const colorRT = new THREE.WebGLRenderTarget(rtWidth, rtHeight, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: colorType,
    depthBuffer: true,
    stencilBuffer: false,
    depthTexture: depthTex,
  });

  const normalRT = new THREE.WebGLRenderTarget(rtWidth, rtHeight, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    depthBuffer: true,
    stencilBuffer: false,
  });

  // Half-resolution depth-aware bilateral SSAO targets (4x fewer shaded SSAO pixels + smoother noise-free occlusion)
  const aoW = Math.max(1, Math.ceil(rtWidth / 2));
  const aoH = Math.max(1, Math.ceil(rtHeight / 2));

  const aoRT_A = new THREE.WebGLRenderTarget(aoW, aoH, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    depthBuffer: false,
    stencilBuffer: false,
  });

  const aoRT_B = new THREE.WebGLRenderTarget(aoW, aoH, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    depthBuffer: false,
    stencilBuffer: false,
  });

  // Quarter-resolution separable Gaussian bloom targets in RGBA8 (bloomExtract outputs clamped sRGB [0..1])
  const bloomW = Math.max(1, Math.ceil(rtWidth / 4));
  const bloomH = Math.max(1, Math.ceil(rtHeight / 4));

  const bloomRT_A = new THREE.WebGLRenderTarget(bloomW, bloomH, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    depthBuffer: false,
    stencilBuffer: false,
  });

  const bloomRT_B = new THREE.WebGLRenderTarget(bloomW, bloomH, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    depthBuffer: false,
    stencilBuffer: false,
  });

  const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  postCamera.updateMatrixWorld(true);
  postCamera.matrixAutoUpdate = false;

  // Single clipped fullscreen triangle avoids diagonal 2x2 pixel-quad helper overdraw on all 6 fullscreen passes
  const postQuadGeo = new THREE.BufferGeometry();
  postQuadGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
  );
  postQuadGeo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));

  const createFullscreenScene = (material: THREE.Material): THREE.Scene => {
    const passScene = new THREE.Scene();
    passScene.matrixWorldAutoUpdate = false;
    const tri = new THREE.Mesh(postQuadGeo, material);
    tri.frustumCulled = false;
    tri.updateMatrixWorld(true);
    tri.matrixAutoUpdate = false;
    passScene.add(tri);
    return passScene;
  };

  // Pre-folded linear depth constants: linearZ = (near * far) / (far - depth * (far - near))
  const depthParamsVec = new THREE.Vector3(
    camera.near * camera.far,
    camera.far,
    camera.far - camera.near,
  );
  const far95 = camera.far * 0.95;
  const invFar = 1.0 / Math.max(1.0, camera.far);

  // Half-res golden-angle SSAO kernel (4-wide SIMD batched taps with pre-folded rotRad matrix):
  // 12 taps on GPU (3 SIMD batches), 8 evenly-spaced taps on CPU-only (2 SIMD batches)
  const aoKernelGlsl = isSoftwareGl
    ? /* glsl */ `
        ao += aoTap4(
          vUv + rotRad * vec2( 0.3600,  0.0000),
          vUv + rotRad * vec2(-0.3350,  0.3068),
          vUv + rotRad * vec2( 0.0480, -0.5460),
          vUv + rotRad * vec2( 0.3980,  0.4820),
          dC
        );
        ao += aoTap4(
          vUv + rotRad * vec2(-0.6920, -0.1166),
          vUv + rotRad * vec2( 0.5940, -0.5030),
          vUv + rotRad * vec2(-0.0940,  0.8610),
          vUv + rotRad * vec2(-0.5620, -0.7380),
          dC
        );
        ao = clamp((ao * 0.14375), 0.0, 0.72);
      `
    : /* glsl */ `
        ao += aoTap4(
          vUv + rotRad * vec2( 0.3500,  0.0000),
          vUv + rotRad * vec2(-0.3016,  0.2762),
          vUv + rotRad * vec2( 0.0410, -0.4664),
          vUv + rotRad * vec2( 0.3357,  0.4067),
          dC
        );
        ao += aoTap4(
          vUv + rotRad * vec2(-0.5797, -0.0977),
          vUv + rotRad * vec2( 0.4910, -0.4158),
          vUv + rotRad * vec2(-0.0764,  0.7004),
          vUv + rotRad * vec2(-0.4611, -0.6061),
          dC
        );
        ao += aoTap4(
          vUv + rotRad * vec2( 0.8054,  0.1656),
          vUv + rotRad * vec2(-0.6780,  0.5484),
          vUv + rotRad * vec2( 0.1112, -0.9344),
          vUv + rotRad * vec2( 0.5920,  0.8060),
          dC
        );
        ao = clamp((ao * 0.09583333), 0.0, 0.72);
      `;

  // Pass 2a: Half-res golden-angle SSAO using fast Interleaved Gradient Noise + 4-wide SIMD depth taps
  const aoMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tDepth: { value: depthTex },
      uFullTexel: { value: new THREE.Vector2(1 / Math.max(1, rtWidth), 1 / Math.max(1, rtHeight)) },
      uDepthParams: { value: depthParamsVec.clone() },
      uFar95: { value: far95 },
      uInvFar: { value: invFar },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDepth;
      uniform vec2 uFullTexel;
      uniform vec3 uDepthParams;
      uniform float uFar95;
      uniform float uInvFar;
      varying vec2 vUv;

      float readLinearDepth(vec2 uv) {
        return uDepthParams.x / (uDepthParams.y - texture2D(tDepth, uv).x * uDepthParams.z);
      }

      float aoTap4(vec2 uv0, vec2 uv1, vec2 uv2, vec2 uv3, float dC) {
        vec4 zRaw = vec4(
          texture2D(tDepth, uv0).x,
          texture2D(tDepth, uv1).x,
          texture2D(tDepth, uv2).x,
          texture2D(tDepth, uv3).x
        );
        vec4 diffs = vec4(dC) - (uDepthParams.x / (uDepthParams.y - zRaw * uDepthParams.z));
        vec4 contrib =
          smoothstep(vec4(0.014), vec4(0.095), diffs) *
          (vec4(1.0) - smoothstep(vec4(0.08), vec4(0.48), diffs));
        return dot(contrib, vec4(1.0));
      }

      void main() {
        float dC = readLinearDepth(vUv);
        if (dC >= uFar95) {
          gl_FragColor = vec4(0.0, 1.0, 1.0, 1.0);
          return;
        }

        float radPx = clamp(24.0 / max(dC, 0.65), 4.0, 26.0);
        vec2 rad = uFullTexel * radPx;

        float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        float ang = ign * 6.2831853;
        float ca = cos(ang);
        float sa = sin(ang);
        // Pre-folded rotation + texel radius matrix (mathematically identical to (rot * v) * rad)
        mat2 rotRad = mat2(ca * rad.x, -sa * rad.y, sa * rad.x, ca * rad.y);

        float ao = 0.0;
        ${aoKernelGlsl}

        // Pack 16-bit normalized linear depth into .gb for edge-preserving bilateral denoise
        float dNorm = clamp(dC * uInvFar, 0.0, 0.9999);
        float dScaled = dNorm * 255.0;
        float dHi = floor(dScaled) / 255.0;
        float dLo = fract(dScaled);
        gl_FragColor = vec4(ao, dHi, dLo, 1.0);
      }
    `,
  });
  const aoScene = createFullscreenScene(aoMat);

  // Pass 2b: Half-res 5-tap depth-preserving bilateral denoise (vertex-precomputed UVs avoid dependent texture reads)
  const aoBlurMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tAO: { value: aoRT_A.texture },
      uAoTexel: { value: new THREE.Vector2(1 / aoW, 1 / aoH) },
    },
    vertexShader: /* glsl */ `
      uniform vec2 uAoTexel;
      varying vec2 vUv;
      varying vec2 vUv00;
      varying vec2 vUv10;
      varying vec2 vUv01;
      varying vec2 vUv11;
      void main() {
        vUv = uv;
        vUv00 = uv + vec2(-uAoTexel.x, -uAoTexel.y);
        vUv10 = uv + vec2( uAoTexel.x, -uAoTexel.y);
        vUv01 = uv + vec2(-uAoTexel.x,  uAoTexel.y);
        vUv11 = uv + vec2( uAoTexel.x,  uAoTexel.y);
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tAO;
      varying vec2 vUv;
      varying vec2 vUv00;
      varying vec2 vUv10;
      varying vec2 vUv01;
      varying vec2 vUv11;

      void main() {
        vec4 c = texture2D(tAO, vUv);
        // Sky/exterior pixels pack dHi = 1.0 (valid geometry max is 254/255 ≈ 0.9961) and are skipped in composite
        if (c.g > 0.998) {
          gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
          return;
        }
        float dC = c.g + c.b * 0.00392157;

        vec4 s0 = texture2D(tAO, vUv00);
        vec4 s1 = texture2D(tAO, vUv10);
        vec4 s2 = texture2D(tAO, vUv01);
        vec4 s3 = texture2D(tAO, vUv11);

        vec4 dN = vec4(s0.g, s1.g, s2.g, s3.g) + vec4(s0.b, s1.b, s2.b, s3.b) * 0.00392157;
        vec4 dd = abs(dN - vec4(dC)) * 420.0;
        vec4 w = vec4(1.0) / (vec4(1.0) + dd * dd);

        float sum = c.r * 2.0 + dot(vec4(s0.r, s1.r, s2.r, s3.r), w);
        float wSum = 2.0 + dot(w, vec4(1.0));
        gl_FragColor = vec4(sum / wSum, 0.0, 0.0, 1.0);
      }
    `,
  });
  const aoBlurScene = createFullscreenScene(aoBlurMat);

  // Pass 2c: Quarter-res 4x4 box downsample + bright window sunlight threshold extraction (vertex-precomputed UVs)
  const bloomExtractMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tColor: { value: colorRT.texture },
      uSrcTexel: { value: new THREE.Vector2(1 / Math.max(1, rtWidth), 1 / Math.max(1, rtHeight)) },
    },
    vertexShader: /* glsl */ `
      uniform vec2 uSrcTexel;
      varying vec2 vUv00;
      varying vec2 vUv10;
      varying vec2 vUv01;
      varying vec2 vUv11;
      void main() {
        vUv00 = uv + vec2(-uSrcTexel.x, -uSrcTexel.y);
        vUv10 = uv + vec2( uSrcTexel.x, -uSrcTexel.y);
        vUv01 = uv + vec2(-uSrcTexel.x,  uSrcTexel.y);
        vUv11 = uv + vec2( uSrcTexel.x,  uSrcTexel.y);
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tColor;
      varying vec2 vUv00;
      varying vec2 vUv10;
      varying vec2 vUv01;
      varying vec2 vUv11;

      ${FAST_LINEAR_TO_SRGB_GLSL}

      vec3 extractTap(vec2 uv) {
        vec4 s = texture2D(tColor, uv);
        if (s.a < 0.5) return vec3(0.0);
        if (max(s.r, max(s.g, s.b)) <= 0.88) return vec3(0.0);
        vec3 sr = linearToSRGB(s.rgb);
        return sr * smoothstep(0.95, 1.04, max(sr.r, max(sr.g, sr.b)));
      }

      void main() {
        vec3 acc =
          extractTap(vUv00) +
          extractTap(vUv10) +
          extractTap(vUv01) +
          extractTap(vUv11);
        gl_FragColor = vec4(acc * 0.25, 1.0);
      }
    `,
  });
  const bloomExtractScene = createFullscreenScene(bloomExtractMat);

  // Pass 2d / 2e: Separable 9-tap hardware-bilinear Gaussian blur (vertex-precomputed UVs)
  const bloomBlurMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tInput: { value: bloomRT_A.texture },
      uDir: { value: new THREE.Vector2(1 / bloomW, 0) },
    },
    vertexShader: /* glsl */ `
      uniform vec2 uDir;
      varying vec2 vUv;
      varying vec2 vUvP1;
      varying vec2 vUvM1;
      varying vec2 vUvP2;
      varying vec2 vUvM2;
      void main() {
        vUv = uv;
        vec2 d1 = uDir * 1.95;
        vec2 d2 = uDir * 4.55;
        vUvP1 = uv + d1;
        vUvM1 = uv - d1;
        vUvP2 = uv + d2;
        vUvM2 = uv - d2;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tInput;
      varying vec2 vUv;
      varying vec2 vUvP1;
      varying vec2 vUvM1;
      varying vec2 vUvP2;
      varying vec2 vUvM2;

      void main() {
        vec3 sum = texture2D(tInput, vUv).rgb * 0.22702703;
        sum += (texture2D(tInput, vUvP1).rgb + texture2D(tInput, vUvM1).rgb) * 0.31621622;
        sum += (texture2D(tInput, vUvP2).rgb + texture2D(tInput, vUvM2).rgb) * 0.07027027;
        gl_FragColor = vec4(sum, 1.0);
      }
    `,
  });
  const bloomBlurScene = createFullscreenScene(bloomBlurMat);

  const postMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tColor: { value: colorRT.texture },
      tBloom: { value: bloomRT_A.texture },
      tAO: { value: aoRT_B.texture },
      tDepth: { value: depthTex },
      tNormal: { value: normalRT.texture },
      uResolution: { value: new THREE.Vector2(rtWidth, rtHeight) },
      uTexelSize: { value: new THREE.Vector2(1 / Math.max(1, rtWidth), 1 / Math.max(1, rtHeight)) },
      uDepthParams: { value: depthParamsVec.clone() },
      uFar95: { value: far95 },
      uOutlineStrength: { value: 0.72 },
      uOutlineColorSrgb: { value: new THREE.Vector3(0x5a / 255, 0x34 / 255, 0x54 / 255) },
      uExposure: { value: 1.02 },
      uBloomStrength: { value: 0.34 },
      uMotionBlurStrength: { value: 0.0 },
      uCurrToPrevClip: { value: new THREE.Matrix4() },
    },
    vertexShader: /* glsl */ `
      uniform vec2 uTexelSize;
      varying vec2 vUv;
      varying vec2 vUv00;
      varying vec2 vUv11;
      varying vec2 vUv10;
      varying vec2 vUv01;
      void main() {
        vUv = uv;
        vec2 o = uTexelSize * 1.05;
        vUv00 = uv + vec2(-o.x, -o.y);
        vUv11 = uv + vec2( o.x,  o.y);
        vUv10 = uv + vec2( o.x, -o.y);
        vUv01 = uv + vec2(-o.x,  o.y);
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tColor;
      uniform sampler2D tBloom;
      uniform sampler2D tAO;
      uniform sampler2D tDepth;
      uniform sampler2D tNormal;
      uniform vec3 uDepthParams;
      uniform float uFar95;
      uniform float uOutlineStrength;
      uniform vec3 uOutlineColorSrgb;
      uniform float uExposure;
      uniform float uBloomStrength;
      uniform float uMotionBlurStrength;
      uniform mat4 uCurrToPrevClip;
      varying vec2 vUv;
      varying vec2 vUv00;
      varying vec2 vUv11;
      varying vec2 vUv10;
      varying vec2 vUv01;

      ${FAST_LINEAR_TO_SRGB_GLSL}

      vec3 adjustSat(vec3 c, float sat) {
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        return mix(vec3(l), c, sat);
      }

      void main() {
        vec4 rawSample = texture2D(tColor, vUv);

        // Bypass post-process shader completely on raw UI screens (phone & desktop monitor)
        if (rawSample.a < 0.5) {
          gl_FragColor = vec4(clamp(linearToSRGB(rawSample.rgb), 0.0, 1.0), 1.0);
          return;
        }

        float rawZ = texture2D(tDepth, vUv).x;
        float motionOutlineFade = 1.0;

        // Per-pixel 3D depth-reprojected camera velocity motion blur during navigation flights
        if (uMotionBlurStrength > 0.001) {
          vec4 clipPos = vec4(vUv * 2.0 - 1.0, rawZ * 2.0 - 1.0, 1.0);
          vec4 prevClip = uCurrToPrevClip * clipPos;
          if (prevClip.w > 0.0001) {
            vec2 prevUv = (prevClip.xy / prevClip.w) * 0.5 + 0.5;
            vec2 vel = (prevUv - vUv) * uMotionBlurStrength;
            float velLen = length(vel);
            if (velLen > 0.026) {
              vel *= 0.026 / velLen;
              velLen = 0.026;
            }
            if (velLen > 0.0006) {
              motionOutlineFade = 1.0 / (1.0 + velLen * 42.0);
              vec3 acc = rawSample.rgb * 0.24;
              float wSum = 0.24;
              vec2 d1 = vel * 0.17;
              vec2 d2 = vel * 0.34;
              vec2 d3 = vel * 0.50;

              vec4 sP1 = texture2D(tColor, clamp(vUv + d1, 0.001, 0.999));
              if (sP1.a >= 0.5) { acc += sP1.rgb * 0.19; wSum += 0.19; }
              vec4 sM1 = texture2D(tColor, clamp(vUv - d1, 0.001, 0.999));
              if (sM1.a >= 0.5) { acc += sM1.rgb * 0.19; wSum += 0.19; }

              vec4 sP2 = texture2D(tColor, clamp(vUv + d2, 0.001, 0.999));
              if (sP2.a >= 0.5) { acc += sP2.rgb * 0.13; wSum += 0.13; }
              vec4 sM2 = texture2D(tColor, clamp(vUv - d2, 0.001, 0.999));
              if (sM2.a >= 0.5) { acc += sM2.rgb * 0.13; wSum += 0.13; }

              vec4 sP3 = texture2D(tColor, clamp(vUv + d3, 0.001, 0.999));
              if (sP3.a >= 0.5) { acc += sP3.rgb * 0.06; wSum += 0.06; }
              vec4 sM3 = texture2D(tColor, clamp(vUv - d3, 0.001, 0.999));
              if (sM3.a >= 0.5) { acc += sM3.rgb * 0.06; wSum += 0.06; }

              rawSample.rgb = acc / wSum;
            }
          }
        }

        vec3 col = linearToSRGB(rawSample.rgb);

        // Dreamy quarter-res separable window sunlight bloom
        if (uBloomStrength > 0.001) {
          col += texture2D(tBloom, vUv).rgb * (2.1 * uBloomStrength);
        }

        // MiSide pastel color grading matched to reference screenshot
        col *= uExposure;
        float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
        vec3 shadowTint = vec3(1.04, 0.93, 0.96);
        vec3 hiTint     = vec3(1.04, 0.98, 0.95);
        col *= mix(shadowTint, hiTint, smoothstep(0.15, 0.85, luma));
        col = adjustSat(col, 1.12);
        col = col / (1.0 + 0.14 * max(col - vec3(0.86), vec3(0.0)));

        float dC = uDepthParams.x / (uDepthParams.y - rawZ * uDepthParams.z);
        if (dC < uFar95) {
          // Soft Dusty-Rose Bilateral SSAO (1 bilinear tap from denoised half-res AO buffer)
          float ao = texture2D(tAO, vUv).r;
          vec3 aoColor = col * vec3(0.66, 0.50, 0.57);
          col = mix(col, aoColor, ao);

          // Crisp full-resolution plum anime ink outlines (Depth + Normal Roberts Cross)
          // Early-skip past outline fade distance (14m); neighbor UVs are precomputed in vertex shader
          if (dC < 14.0) {
            vec4 zRaw = vec4(
              texture2D(tDepth, vUv00).x,
              texture2D(tDepth, vUv11).x,
              texture2D(tDepth, vUv10).x,
              texture2D(tDepth, vUv01).x
            );
            vec4 d4 = uDepthParams.x / (uDepthParams.y - zRaw * uDepthParams.z);

            float dDiff = (abs(d4.x - d4.y) + abs(d4.z - d4.w)) / max(dC, 0.35);
            float depthEdge = smoothstep(0.016, 0.048, dDiff);

            // Skip all 4 normal fetches + 2 length() calls whenever depthEdge already exceeds max normalEdge (0.52)
            float edgeMax = depthEdge;
            if (depthEdge < 0.52) {
              vec3 dt1 = texture2D(tNormal, vUv00).xyz - texture2D(tNormal, vUv11).xyz;
              vec3 dt2 = texture2D(tNormal, vUv10).xyz - texture2D(tNormal, vUv01).xyz;
              // Cauchy-Schwarz: a+b > 0.34 => a^2+b^2 > 0.34^2 / 2 = 0.0578; skip both sqrt()s on flat interiors
              float dSq = dot(dt1, dt1) + dot(dt2, dt2);
              if (dSq > 0.0578) {
                float nDiffHalf = length(dt1) + length(dt2);
                float normalEdge = smoothstep(0.34, 0.65, nDiffHalf) * 0.52;
                edgeMax = max(depthEdge, normalEdge);
              }
            }

            if (edgeMax > 0.001) {
              float distFade = 1.0 - smoothstep(6.5, 14.0, dC);
              float edge = edgeMax * distFade * uOutlineStrength * motionOutlineFade;
              if (edge > 0.001) {
                vec3 ink = mix(uOutlineColorSrgb, uOutlineColorSrgb * col * 1.4, 0.35);
                col = mix(col, ink, edge);
              }
            }
          }
        }

        gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
      }
    `,
  });

  const postScene = createFullscreenScene(postMat);

  let curBloomW = bloomW;
  let curBloomH = bloomH;
  const hiddenPrevVis: boolean[] = [];

  // Reprojection matrices for per-pixel camera velocity motion blur
  let hasPrevViewProj = false;
  const _prevViewProj = new THREE.Matrix4();
  const _currViewProj = new THREE.Matrix4();
  const _currInvViewProj = new THREE.Matrix4();
  const _currToPrevClip = new THREE.Matrix4();

  // Lossless stationary-camera cache for Pass 2 (`normalRT`), Pass 2a/2b (`aoRT`), and Pass 2c-2e (`bloomRT`).
  // Reused only when camera matrixWorld/fov/aspect and all solid depth-writing geometry are unchanged.
  let geometryBuffersValid = false;
  let bloomBufferValid = false;
  let cachedMeshEntriesCount = -1;
  let cachedCameraFov = -1;
  let cachedCameraAspect = -1;
  const cachedCameraMatrix = new Float64Array(16);

  const invalidateStaticBackdrop = () => {
    bloomBufferValid = false;
  };

  const invalidateGeometryBuffers = () => {
    geometryBuffersValid = false;
    bloomBufferValid = false;
    cachedMeshEntriesCount = -1;
    hasPrevViewProj = false;
    postMat.uniforms.uMotionBlurStrength.value = 0;
  };

  return {
    colorRT,
    normalRT,
    postMat,
    invalidateGeometryBuffers,
    invalidateStaticBackdrop,
    resize(width: number, height: number) {
      const w = Math.max(1, width);
      const h = Math.max(1, height);
      colorRT.setSize(w, h);
      normalRT.setSize(w, h);
      postMat.uniforms.uResolution.value.set(w, h);
      postMat.uniforms.uTexelSize.value.set(1 / w, 1 / h);
      aoMat.uniforms.uFullTexel.value.set(1 / w, 1 / h);
      bloomExtractMat.uniforms.uSrcTexel.value.set(1 / w, 1 / h);

      const nextAoW = Math.max(1, Math.ceil(w / 2));
      const nextAoH = Math.max(1, Math.ceil(h / 2));
      aoRT_A.setSize(nextAoW, nextAoH);
      aoRT_B.setSize(nextAoW, nextAoH);
      aoBlurMat.uniforms.uAoTexel.value.set(1 / nextAoW, 1 / nextAoH);

      curBloomW = Math.max(1, Math.ceil(w / 4));
      curBloomH = Math.max(1, Math.ceil(h / 4));
      bloomRT_A.setSize(curBloomW, curBloomH);
      bloomRT_B.setSize(curBloomW, curBloomH);
      invalidateGeometryBuffers();
    },
    render(
      r: THREE.WebGLRenderer,
      scene: THREE.Scene,
      cam: THREE.PerspectiveCamera,
      meshEntries: MeshNormalEntry[],
      dustMotes: THREE.Points,
      normalPassHidden?: ReadonlyArray<THREE.Object3D | null | undefined>,
      isDynamicGeometry = true,
      normalBatch?: StaticNormalBatch | null,
      motionBlurScale = 0,
      dtSec = 0.01667,
    ) {
      // Update per-pixel depth-reprojection matrix (`prevVP * invCurrVP`) for navigation motion blur
      _currViewProj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      if (hasPrevViewProj && motionBlurScale > 0.001) {
        _currInvViewProj.copy(_currViewProj).invert();
        _currToPrevClip.multiplyMatrices(_prevViewProj, _currInvViewProj);
        const clipDelta = computeClipReprojectionDelta(_currToPrevClip.elements);
        const blurStrength = computeNavigationMotionBlurStrength({
          enabledScale: motionBlurScale,
          dtSec,
          clipDelta,
        });
        postMat.uniforms.uMotionBlurStrength.value = blurStrength;
        if (blurStrength > 0.001) {
          (postMat.uniforms.uCurrToPrevClip.value as THREE.Matrix4).copy(_currToPrevClip);
        }
      } else {
        postMat.uniforms.uMotionBlurStrength.value = 0;
      }
      _prevViewProj.copy(_currViewProj);
      hasPrevViewProj = true;

      // Check whether camera + solid scene are unchanged since the previous frame
      const reuseGeometryPasses = canReuseGeometryBuffers({
        buffersValid: geometryBuffersValid,
        isDynamicGeometry,
        meshEntriesCount: meshEntries.length,
        cachedMeshEntriesCount,
        cameraFov: cam.fov,
        cachedCameraFov,
        cameraAspect: cam.aspect,
        cachedCameraAspect,
        cameraMatrixElements: cam.matrixWorld.elements,
        cachedMatrixElements: cachedCameraMatrix,
      });

      // Pass 1: Color + baked soft shadows -> colorRT + depthTex
      r.setRenderTarget(colorRT);
      r.setClearAlpha(1);
      if (!r.autoClear) r.clear();
      r.render(scene, cam);

      const prevSortObjects = r.sortObjects;

      // Pass 2: View-space normals -> normalRT (reuses exact world matrices computed in Pass 1)
      if (!reuseGeometryPasses && meshEntries.length > 0) {
        const prevShadowAuto = r.shadowMap.autoUpdate;
        const prevClearAlpha = r.getClearAlpha();
        r.getClearColor(_prevClearColor);

        r.shadowMap.autoUpdate = false;
        r.sortObjects = false;

        const useStaticBatch =
          normalBatch !== null &&
          normalBatch !== undefined &&
          normalBatch.sourceMeshCount === meshEntries.length;

        if (useStaticBatch) {
          // Fast lossless path: render all static room/furniture geometry in <= 2 draw calls,
          // then overlay only visible dynamic subtrees (e.g. hardcover book, smartphone).
          const dynEntries = normalBatch.dynamicEntries;
          const dynRoots = normalBatch.dynamicRoots;
          const prevAutoClearPass2 = r.autoClear;

          try {
            r.setRenderTarget(normalRT);
            r.setClearColor(NORMAL_CLEAR_COLOR, 1);
            if (!r.autoClear) r.clear();
            r.render(normalBatch.scene, cam);

            if (dynRoots.length > 0) {
              let anyVisibleDynRoot = false;
              for (let i = 0; i < dynRoots.length; i++) {
                if (dynRoots[i].visible) {
                  anyVisibleDynRoot = true;
                  break;
                }
              }
              if (anyVisibleDynRoot) {
                if (normalPassHidden) {
                  hiddenPrevVis.length = normalPassHidden.length;
                  for (let i = 0; i < normalPassHidden.length; i++) {
                    const obj = normalPassHidden[i];
                    if (obj) {
                      hiddenPrevVis[i] = obj.visible;
                      obj.visible = false;
                    }
                  }
                }
                for (let i = 0; i < dynEntries.length; i++) {
                  const e = dynEntries[i];
                  if (!e.mesh.visible || (e.visibilityRoot && !e.visibilityRoot.visible)) continue;
                  e.mesh.material = e.isArray ? e.normalMats : e.normalMats[0];
                }
                r.autoClear = false;
                try {
                  for (let i = 0; i < dynRoots.length; i++) {
                    const root = dynRoots[i];
                    if (!root.visible) continue;
                    const prevRootAuto = root.matrixWorldAutoUpdate;
                    root.matrixWorldAutoUpdate = false;
                    try {
                      r.render(root, cam);
                    } finally {
                      root.matrixWorldAutoUpdate = prevRootAuto;
                    }
                  }
                } finally {
                  r.autoClear = prevAutoClearPass2;
                  for (let i = 0; i < dynEntries.length; i++) {
                    const e = dynEntries[i];
                    if (!e.mesh.visible || (e.visibilityRoot && !e.visibilityRoot.visible)) continue;
                    e.mesh.material = e.isArray ? e.litMats : e.litMats[0];
                  }
                  if (normalPassHidden) {
                    for (let i = 0; i < normalPassHidden.length; i++) {
                      const obj = normalPassHidden[i];
                      if (obj) {
                        obj.visible = hiddenPrevVis[i];
                      }
                    }
                  }
                }
              }
            }
          } finally {
            r.setClearColor(_prevClearColor, prevClearAlpha);
            r.shadowMap.autoUpdate = prevShadowAuto;
            r.sortObjects = prevSortObjects;
          }
        } else {
          const prevBg = scene.background;
          const prevSceneMatrixAuto = scene.matrixWorldAutoUpdate;

          scene.matrixWorldAutoUpdate = false;
          dustMotes.visible = false;
          scene.background = null;

          if (normalPassHidden) {
            hiddenPrevVis.length = normalPassHidden.length;
            for (let i = 0; i < normalPassHidden.length; i++) {
              const obj = normalPassHidden[i];
              if (obj) {
                hiddenPrevVis[i] = obj.visible;
                obj.visible = false;
              }
            }
          }

          for (let i = 0; i < meshEntries.length; i++) {
            const e = meshEntries[i];
            if (!e.mesh.visible || (e.visibilityRoot && !e.visibilityRoot.visible)) continue;
            e.mesh.material = e.isArray ? e.normalMats : e.normalMats[0];
          }

          try {
            r.setRenderTarget(normalRT);
            r.setClearColor(NORMAL_CLEAR_COLOR, 1);
            if (!r.autoClear) r.clear();
            r.render(scene, cam);
          } finally {
            r.setClearColor(_prevClearColor, prevClearAlpha);
            for (let i = 0; i < meshEntries.length; i++) {
              const e = meshEntries[i];
              if (!e.mesh.visible || (e.visibilityRoot && !e.visibilityRoot.visible)) continue;
              e.mesh.material = e.isArray ? e.litMats : e.litMats[0];
            }

            if (normalPassHidden) {
              for (let i = 0; i < normalPassHidden.length; i++) {
                const obj = normalPassHidden[i];
                if (obj) {
                  obj.visible = hiddenPrevVis[i];
                }
              }
            }

            scene.background = prevBg;
            dustMotes.visible = true;
            scene.matrixWorldAutoUpdate = prevSceneMatrixAuto;
            r.shadowMap.autoUpdate = prevShadowAuto;
            r.sortObjects = prevSortObjects;
          }
        }
      }

      // All fullscreen triangle passes overwrite 100% of every pixel (depthTest/depthWrite = false),
      // so disabling autoClear & sortObjects skips redundant framebuffer clears and render-list sorting every frame.
      const prevAutoClear = r.autoClear;
      r.autoClear = false;
      r.sortObjects = false;
      const isFastCameraFlight =
        postMat.uniforms.uMotionBlurStrength.value > 0.08 &&
        geometryBuffersValid &&
        bloomBufferValid;
      const runAoThisFrame = !reuseGeometryPasses && (!isFastCameraFlight || (r.info.render.frame & 1) === 0);
      const runBloomThisFrame =
        postMat.uniforms.uBloomStrength.value > 0.001 &&
        (!reuseGeometryPasses || !bloomBufferValid) &&
        (!isFastCameraFlight || (r.info.render.frame & 1) === 1);
      try {
        // Pass 2a / 2b: Half-res bilateral SSAO (extract -> depth-aware denoise)
        if (runAoThisFrame) {
          r.setRenderTarget(aoRT_A);
          r.render(aoScene, postCamera);
          r.setRenderTarget(aoRT_B);
          r.render(aoBlurScene, postCamera);
        }
        if (!reuseGeometryPasses && meshEntries.length > 0) {
          const els = cam.matrixWorld.elements;
          for (let i = 0; i < 16; i++) {
            cachedCameraMatrix[i] = els[i];
          }
          cachedCameraFov = cam.fov;
          cachedCameraAspect = cam.aspect;
          cachedMeshEntriesCount = meshEntries.length;
          geometryBuffersValid = true;
        }

        // Pass 2c / 2d / 2e: Quarter-res separable Gaussian bloom (losslessly reused when camera & solid scene are stationary)
        if (runBloomThisFrame) {
          r.setRenderTarget(bloomRT_A);
          r.render(bloomExtractScene, postCamera);

          bloomBlurMat.uniforms.tInput.value = bloomRT_A.texture;
          bloomBlurMat.uniforms.uDir.value.set(1 / curBloomW, 0);
          r.setRenderTarget(bloomRT_B);
          r.render(bloomBlurScene, postCamera);

          bloomBlurMat.uniforms.tInput.value = bloomRT_B.texture;
          bloomBlurMat.uniforms.uDir.value.set(0, 1 / curBloomH);
          r.setRenderTarget(bloomRT_A);
          r.render(bloomBlurScene, postCamera);
          bloomBufferValid = true;
        }

        // Pass 3: Full-res composite (color grading + denoised SSAO + bloom + crisp anime outlines) -> screen
        r.setRenderTarget(null);
        r.render(postScene, postCamera);
      } finally {
        r.autoClear = prevAutoClear;
        r.sortObjects = prevSortObjects;
      }
    },
    async warmUp(
      r: THREE.WebGLRenderer,
      scene: THREE.Scene,
      cam: THREE.PerspectiveCamera,
      meshEntries: MeshNormalEntry[],
      dustMotes: THREE.Points,
      normalPassHidden?: ReadonlyArray<THREE.Object3D | null | undefined>,
      normalBatch?: StaticNormalBatch | null,
    ) {
      const rAny = r as THREE.WebGLRenderer & {
        compileAsync?: (obj: THREE.Object3D, c: THREE.Camera) => Promise<THREE.Object3D>;
      };
      const compileScene = async (s: THREE.Scene, c: THREE.Camera) => {
        if (typeof rAny.compileAsync === 'function') {
          try {
            await rAny.compileAsync(s, c);
            return;
          } catch {
            // Fallback to sync compile
          }
        }
        r.compile(s, c);
      };

      const yieldTick = () =>
        new Promise<void>((resolve) => {
          if (typeof window !== 'undefined') window.setTimeout(resolve, 0);
          else setTimeout(resolve, 0);
        });

      // 1. Pre-compile all 5 cel-shading & post-process fullscreen shaders, yielding between each
      //    so drivers without KHR_parallel_shader_compile never stack all 5 links into one long task.
      await compileScene(aoScene, postCamera);
      await yieldTick();
      await compileScene(aoBlurScene, postCamera);
      await yieldTick();
      await compileScene(bloomExtractScene, postCamera);
      await yieldTick();
      await compileScene(bloomBlurScene, postCamera);
      await yieldTick();
      await compileScene(postScene, postCamera);
      await yieldTick();

      // 2. Pre-compile the view-space normal outline pass materials (normalMatFront / normalMatDouble)
      if (meshEntries.length > 0) {
        const prevBg = scene.background;
        const prevShadowAuto = r.shadowMap.autoUpdate;
        const prevTarget = r.getRenderTarget();
        const savedCulled: Array<{ obj: THREE.Object3D; culled: boolean }> = [];

        try {
          if (!isSoftwareGl) {
            // Temporarily disable frustum culling for 1 offscreen warm-up pass so off-camera meshes
            // (monitor, piano, wardrobe, vanity, book) upload VBOs and bind PSOs against colorRT & normalRT.
            scene.traverse((obj) => {
              if ((obj as THREE.Mesh).isMesh) {
                savedCulled.push({ obj, culled: obj.frustumCulled });
                obj.frustumCulled = false;
              }
            });

            r.setRenderTarget(colorRT);
            r.setClearAlpha(1);
            if (!r.autoClear) r.clear();
            r.render(scene, cam);
          }

          r.shadowMap.autoUpdate = false;
          dustMotes.visible = false;
          scene.background = null;

          if (normalPassHidden) {
            hiddenPrevVis.length = normalPassHidden.length;
            for (let i = 0; i < normalPassHidden.length; i++) {
              const obj = normalPassHidden[i];
              if (obj) {
                hiddenPrevVis[i] = obj.visible;
                obj.visible = false;
              }
            }
          }

          for (let i = 0; i < meshEntries.length; i++) {
            const e = meshEntries[i];
            e.mesh.material = e.isArray ? e.normalMats : e.normalMats[0];
          }

          await yieldTick();
          await compileScene(scene, cam);

          if (!isSoftwareGl) {
            r.setRenderTarget(normalRT);
            const prevClearAlpha = r.getClearAlpha();
            r.getClearColor(_prevClearColor);
            r.setClearColor(NORMAL_CLEAR_COLOR, 1);
            if (!r.autoClear) r.clear();
            if (normalBatch) {
              await compileScene(normalBatch.scene, cam);
              r.render(normalBatch.scene, cam);
            } else {
              r.render(scene, cam);
            }
            r.setClearColor(_prevClearColor, prevClearAlpha);
          }
        } finally {
          for (let i = 0; i < meshEntries.length; i++) {
            const e = meshEntries[i];
            e.mesh.material = e.isArray ? e.litMats : e.litMats[0];
          }
          for (let i = 0; i < savedCulled.length; i++) {
            savedCulled[i].obj.frustumCulled = savedCulled[i].culled;
          }
          if (normalPassHidden) {
            for (let i = 0; i < normalPassHidden.length; i++) {
              const obj = normalPassHidden[i];
              if (obj) {
                obj.visible = hiddenPrevVis[i];
              }
            }
          }
          scene.background = prevBg;
          dustMotes.visible = true;
          r.shadowMap.autoUpdate = prevShadowAuto;
          r.setRenderTarget(prevTarget);
        }
      }

      // 3. Execute all 5 post-process passes once into their offscreen targets on hardware GPUs
      //    so FBO attachments, depth textures, and fragment pipelines are 100% warm before frame 1.
      if (!isSoftwareGl) {
        const prevTarget = r.getRenderTarget();
        const prevAutoClear = r.autoClear;
        r.autoClear = false;
        try {
          r.setRenderTarget(aoRT_A);
          r.render(aoScene, postCamera);
          r.setRenderTarget(aoRT_B);
          r.render(aoBlurScene, postCamera);

          r.setRenderTarget(bloomRT_A);
          r.render(bloomExtractScene, postCamera);
          bloomBlurMat.uniforms.tInput.value = bloomRT_A.texture;
          bloomBlurMat.uniforms.uDir.value.set(1 / curBloomW, 0);
          r.setRenderTarget(bloomRT_B);
          r.render(bloomBlurScene, postCamera);
          bloomBlurMat.uniforms.tInput.value = bloomRT_B.texture;
          bloomBlurMat.uniforms.uDir.value.set(0, 1 / curBloomH);
          r.setRenderTarget(bloomRT_A);
          r.render(bloomBlurScene, postCamera);

          r.setRenderTarget(null);
          r.render(postScene, postCamera);
        } finally {
          r.autoClear = prevAutoClear;
          r.setRenderTarget(prevTarget);
        }
      }
      // Warm-up disables frustum culling during offscreen compilation, so force the real first frame to refresh geometry buffers
      invalidateGeometryBuffers();
    },
    dispose() {
      colorRT.dispose();
      normalRT.dispose();
      aoRT_A.dispose();
      aoRT_B.dispose();
      bloomRT_A.dispose();
      bloomRT_B.dispose();
      depthTex.dispose();
      postQuadGeo.dispose();
      aoMat.dispose();
      aoBlurMat.dispose();
      bloomExtractMat.dispose();
      bloomBlurMat.dispose();
      postMat.dispose();
    },
  };
}
