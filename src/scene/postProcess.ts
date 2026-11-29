import * as THREE from 'three';
import type { MeshNormalEntry } from '../types/scene';

export interface PostProcessPipeline {
  colorRT: THREE.WebGLRenderTarget;
  normalRT: THREE.WebGLRenderTarget;
  postMat: THREE.ShaderMaterial;
  resize: (width: number, height: number) => void;
  render: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    meshEntries: MeshNormalEntry[],
    dustMotes: THREE.Points,
  ) => void;
  dispose: () => void;
}

const NORMAL_CLEAR_COLOR = new THREE.Color(0.5, 0.5, 1.0);

export function createPostProcessPipeline(
  renderer: THREE.WebGLRenderer,
  camera: THREE.PerspectiveCamera,
  rtWidth: number,
  rtHeight: number,
): PostProcessPipeline {
  const depthTex = new THREE.DepthTexture(rtWidth, rtHeight);
  depthTex.type = THREE.UnsignedShortType;

  const supportsHalfFloat =
    renderer.capabilities.isWebGL2 &&
    (renderer.extensions.has('EXT_color_buffer_half_float') ||
      renderer.extensions.has('EXT_color_buffer_float'));

  const colorRT = new THREE.WebGLRenderTarget(rtWidth, rtHeight, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: supportsHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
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

  const postScene = new THREE.Scene();
  const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const postMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tColor: { value: colorRT.texture },
      tDepth: { value: depthTex },
      tNormal: { value: normalRT.texture },
      uResolution: { value: new THREE.Vector2(rtWidth, rtHeight) },
      uDepthParams: {
        value: new THREE.Vector3(
          2.0 * camera.near * camera.far,
          camera.far + camera.near,
          camera.far - camera.near,
        ),
      },
      uFar: { value: camera.far },
      uOutlineStrength: { value: 0.72 },
      uOutlineColor: { value: new THREE.Color(0x5a3454) },
      uOutlineColorSrgb: { value: new THREE.Vector3(0x5a / 255, 0x34 / 255, 0x54 / 255) },
      uExposure: { value: 1.02 },
      uBloomStrength: { value: 0.34 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tColor;
      uniform sampler2D tDepth;
      uniform sampler2D tNormal;
      uniform vec2 uResolution;
      uniform vec3 uDepthParams;
      uniform float uFar;
      uniform float uOutlineStrength;
      uniform vec3 uOutlineColor;
      uniform vec3 uOutlineColorSrgb;
      uniform float uExposure;
      uniform float uBloomStrength;
      varying vec2 vUv;

      vec3 linearToSRGB(vec3 c) {
        vec3 cl = clamp(c, vec3(0.0), vec3(1.0));
        return mix(
          cl * 12.92,
          pow(cl, vec3(1.0 / 2.4)) * 1.055 - 0.055,
          step(vec3(0.0031308), cl)
        );
      }

      float readLinearDepth(vec2 uv) {
        float ndc = texture2D(tDepth, uv).x * 2.0 - 1.0;
        return uDepthParams.x / (uDepthParams.y - ndc * uDepthParams.z);
      }

      vec3 readNormal(vec2 uv) {
        return texture2D(tNormal, uv).xyz * 2.0 - 1.0;
      }

      vec3 adjustSat(vec3 c, float sat) {
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        return mix(vec3(l), c, sat);
      }

      vec3 bloomTap(vec2 uv, float wt) {
        vec4 s = texture2D(tColor, uv);
        if (s.a < 0.5) return vec3(0.0);
        if (max(s.r, max(s.g, s.b)) <= 0.88) return vec3(0.0);
        vec3 sr = linearToSRGB(s.rgb);
        return sr * smoothstep(0.95, 1.04, max(sr.r, max(sr.g, sr.b))) * wt;
      }

      float aoTap(vec2 uv, float dC) {
        float diff = dC - readLinearDepth(uv);
        return smoothstep(0.014, 0.095, diff) * smoothstep(0.48, 0.08, abs(diff));
      }

      void main() {
        vec2 texel = 1.0 / uResolution;
        vec4 rawSample = texture2D(tColor, vUv);
        vec3 col = linearToSRGB(rawSample.rgb);

        // Bypass post-process shader completely on raw UI screens (phone & desktop monitor)
        if (rawSample.a < 0.5) {
          gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
          return;
        }

        // Dreamy 3-ring window sunlight bloom (precomputed offsets + fast linear threshold avoids 54 pow() calls on non-bloom pixels)
        if (uBloomStrength > 0.001) {
          vec3 bloom = vec3(0.0);
          // Ring 0 (r=4, w=0.50)
          bloom += bloomTap(vUv + vec2( 4.000,  0.000) * texel, 0.50);
          bloom += bloomTap(vUv + vec2( 2.000,  3.464) * texel, 0.50);
          bloom += bloomTap(vUv + vec2(-2.000,  3.464) * texel, 0.50);
          bloom += bloomTap(vUv + vec2(-4.000,  0.000) * texel, 0.50);
          bloom += bloomTap(vUv + vec2(-2.000, -3.464) * texel, 0.50);
          bloom += bloomTap(vUv + vec2( 2.000, -3.464) * texel, 0.50);
          // Ring 1 (r=11, w=0.34)
          bloom += bloomTap(vUv + vec2( 9.526,  5.500) * texel, 0.34);
          bloom += bloomTap(vUv + vec2( 0.000, 11.000) * texel, 0.34);
          bloom += bloomTap(vUv + vec2(-9.526,  5.500) * texel, 0.34);
          bloom += bloomTap(vUv + vec2(-9.526, -5.500) * texel, 0.34);
          bloom += bloomTap(vUv + vec2( 0.000,-11.000) * texel, 0.34);
          bloom += bloomTap(vUv + vec2( 9.526, -5.500) * texel, 0.34);
          // Ring 2 (r=22, w=0.22)
          bloom += bloomTap(vUv + vec2(11.000, 19.053) * texel, 0.22);
          bloom += bloomTap(vUv + vec2(-11.000, 19.053) * texel, 0.22);
          bloom += bloomTap(vUv + vec2(-22.000,  0.000) * texel, 0.22);
          bloom += bloomTap(vUv + vec2(-11.000,-19.053) * texel, 0.22);
          bloom += bloomTap(vUv + vec2(11.000,-19.053) * texel, 0.22);
          bloom += bloomTap(vUv + vec2( 22.000,  0.000) * texel, 0.22);
          col += bloom * (2.1 / 6.36) * uBloomStrength;
        }

        // MiSide pastel color grading matched to reference screenshot
        col *= uExposure;
        float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
        vec3 shadowTint = vec3(1.04, 0.93, 0.96);
        vec3 hiTint     = vec3(1.04, 0.98, 0.95);
        col *= mix(shadowTint, hiTint, smoothstep(0.15, 0.85, luma));
        col = adjustSat(col, 1.12);
        col = col / (1.0 + 0.14 * max(col - vec3(0.86), vec3(0.0)));

        // Soft Dusty-Rose Screen-Space Ambient Occlusion (SSAO) with precomputed golden-angle kernel
        float dC = readLinearDepth(vUv);
        if (dC < uFar * 0.95) {
          float radPx = clamp(24.0 / max(dC, 0.65), 4.0, 26.0);
          vec2 rad = texel * radPx;
          float ang = fract(sin(dot(vUv * uResolution, vec2(12.9898, 78.233))) * 43758.5453) * 6.28318;
          float ca = cos(ang);
          float sa = sin(ang);
          mat2 rot = mat2(ca, -sa, sa, ca);

          float ao = 0.0;
          ao += aoTap(vUv + (rot * vec2( 0.3500,  0.0000)) * rad, dC);
          ao += aoTap(vUv + (rot * vec2(-0.3016,  0.2762)) * rad, dC);
          ao += aoTap(vUv + (rot * vec2( 0.0410, -0.4664)) * rad, dC);
          ao += aoTap(vUv + (rot * vec2( 0.3357,  0.4067)) * rad, dC);
          ao += aoTap(vUv + (rot * vec2(-0.5797, -0.0977)) * rad, dC);
          ao += aoTap(vUv + (rot * vec2( 0.4910, -0.4158)) * rad, dC);
          ao += aoTap(vUv + (rot * vec2(-0.0764,  0.7004)) * rad, dC);
          ao += aoTap(vUv + (rot * vec2(-0.4611, -0.6061)) * rad, dC);
          ao += aoTap(vUv + (rot * vec2( 0.8054,  0.1656)) * rad, dC);
          ao += aoTap(vUv + (rot * vec2(-0.6780,  0.5484)) * rad, dC);
          ao += aoTap(vUv + (rot * vec2( 0.1112, -0.9344)) * rad, dC);
          ao += aoTap(vUv + (rot * vec2( 0.5920,  0.8060)) * rad, dC);

          ao = clamp((ao / 12.0) * 1.15, 0.0, 0.72);
          vec3 aoColor = col * vec3(0.66, 0.50, 0.57);
          col = mix(col, aoColor, ao);

          // Crisp plum anime ink outlines (Depth + Normal Roberts Cross)
          vec2 o = texel * 1.05;
          float d0 = readLinearDepth(vUv + vec2(-o.x, -o.y));
          float d1 = readLinearDepth(vUv + vec2( o.x,  o.y));
          float d2 = readLinearDepth(vUv + vec2( o.x, -o.y));
          float d3 = readLinearDepth(vUv + vec2(-o.x,  o.y));

          float dDiff = (abs(d0 - d1) + abs(d2 - d3)) / max(dC, 0.35);
          float depthEdge = smoothstep(0.016, 0.048, dDiff);

          vec3 n0 = readNormal(vUv + vec2(-o.x, -o.y));
          vec3 n1 = readNormal(vUv + vec2( o.x,  o.y));
          vec3 n2 = readNormal(vUv + vec2( o.x, -o.y));
          vec3 n3 = readNormal(vUv + vec2(-o.x,  o.y));
          float nDiff = length(n0 - n1) + length(n2 - n3);
          float normalEdge = smoothstep(0.68, 1.30, nDiff) * 0.52;

          float distFade = 1.0 - smoothstep(6.5, 14.0, dC);
          float edge = clamp(max(depthEdge, normalEdge), 0.0, 1.0) * distFade * uOutlineStrength;

          if (edge > 0.001) {
            vec3 ink = mix(uOutlineColorSrgb, uOutlineColorSrgb * col * 1.4, 0.35);
            col = mix(col, ink, edge);
          }
        }

        gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
      }
    `,
  });

  const postQuadGeo = new THREE.PlaneGeometry(2, 2);
  postScene.add(new THREE.Mesh(postQuadGeo, postMat));

  return {
    colorRT,
    normalRT,
    postMat,
    resize(width: number, height: number) {
      colorRT.setSize(width, height);
      normalRT.setSize(width, height);
      postMat.uniforms.uResolution.value.set(width, height);
    },
    render(
      r: THREE.WebGLRenderer,
      scene: THREE.Scene,
      cam: THREE.PerspectiveCamera,
      meshEntries: MeshNormalEntry[],
      dustMotes: THREE.Points,
    ) {
      // Pass 1: Color + baked soft shadows -> colorRT + depthTex
      r.setRenderTarget(colorRT);
      r.setClearAlpha(1);
      r.clear();
      r.render(scene, cam);

      // Pass 2: View-space normals -> normalRT
      if (meshEntries.length > 0) {
        const prevBg = scene.background;
        const prevShadowAuto = r.shadowMap.autoUpdate;
        r.shadowMap.autoUpdate = false;
        dustMotes.visible = false;
        scene.background = null;

        for (let i = 0; i < meshEntries.length; i++) {
          const e = meshEntries[i];
          if (!e.mesh.visible) continue;
          e.mesh.material = e.isArray ? e.normalMats : e.normalMats[0];
        }

        r.setRenderTarget(normalRT);
        r.setClearColor(NORMAL_CLEAR_COLOR, 1);
        r.clear();
        r.render(scene, cam);

        for (let i = 0; i < meshEntries.length; i++) {
          const e = meshEntries[i];
          if (!e.mesh.visible) continue;
          e.mesh.material = e.isArray ? e.litMats : e.litMats[0];
        }
        scene.background = prevBg;
        dustMotes.visible = true;
        r.shadowMap.autoUpdate = prevShadowAuto;
      }

      // Pass 3: Post-process composite -> screen
      r.setRenderTarget(null);
      r.render(postScene, postCamera);
    },
    dispose() {
      colorRT.dispose();
      normalRT.dispose();
      depthTex.dispose();
      postQuadGeo.dispose();
      postMat.dispose();
    },
  };
}
