import * as THREE from 'three';

interface PlanarMirrorConfig {
  hostName: string;
  center: THREE.Vector3;
  frontOffset: number;
  w: number;
  h: number;
  R: THREE.Vector3;
  U: THREE.Vector3;
  N: THREE.Vector3;
  cornerR: number;
}

interface PlanarMirrorEntry {
  mesh: THREE.Mesh;
  hostMesh: THREE.Object3D | null;
  rt: THREE.WebGLRenderTarget;
  texMatrix: THREE.Matrix4;
  vCam: THREE.PerspectiveCamera;
  geo: THREE.PlaneGeometry;
  mat: THREE.ShaderMaterial;
  worldPos: THREE.Vector3;
  worldNorm: THREE.Vector3;
  worldSphere: THREE.Sphere;
  worldBox: THREE.Box3;
  worldCorners: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  halfW: number;
  halfH: number;
  wasCulled: boolean;
}

export interface PlanarMirrorsOptions {
  roomRoot: THREE.Object3D;
  renderer: THREE.WebGLRenderer;
  rtWidth: number;
  rtHeight: number;
  isSoftwareGl: boolean;
  vanityMirrorTransform?: THREE.Matrix4;
}

export interface PlanarMirrorsController {
  resize: (rtWidth: number, rtHeight: number) => void;
  invalidate: () => void;
  isAnyMirrorInFrustum: (camera: THREE.PerspectiveCamera) => boolean;
  render: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    forceDynamic?: boolean,
    onBeforeRender?: () => void,
    onAfterRender?: () => void,
    isCameraFlying?: boolean,
  ) => void;
  warmUp: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
  ) => Promise<void>;
  dispose: () => void;
}

const _mCamPos = new THREE.Vector3();
const _mView = new THREE.Vector3();
const _mLook = new THREE.Vector3();
const _mTarget = new THREE.Vector3();
const _mUp = new THREE.Vector3();
const _mRot = new THREE.Matrix4();
const _mClipPlane = new THREE.Plane();
const _mClipVec = new THREE.Vector4();
const _mQ = new THREE.Vector4();
const _mProjScreen = new THREE.Matrix4();
const _mFrustum = new THREE.Frustum();
const _mCorner = new THREE.Vector4();
const _mCrop = new THREE.Matrix4();

export function computeMirrorCrop(
  width: number,
  height: number,
  minU = 0,
  maxU = 1,
  minV = 0,
  maxV = 1,
) {
  // Guard band for bilinear filtering at the edge of the visible glass.
  const pad = 2;
  const x = Math.max(0, Math.floor(minU * width) - pad);
  const y = Math.max(0, Math.floor(minV * height) - pad);
  const right = Math.min(width, Math.ceil(maxU * width) + pad);
  const top = Math.min(height, Math.ceil(maxV * height) + pad);
  return { x, y, width: right - x, height: top - y };
}

function computeMirrorDimensions(rtWidth: number, rtHeight: number, maxDim: number) {
  const scale = Math.min(1, maxDim / Math.max(rtWidth, rtHeight));
  return { width: Math.max(1, Math.round(rtWidth * scale)), height: Math.max(1, Math.round(rtHeight * scale)) };
}

function allocationSize(needed: number, current: number, limit: number) {
  if (current >= needed && current <= limit && current <= Math.max(64, needed * 2)) return current;
  return Math.min(limit, Math.ceil(needed / 64) * 64);
}

function querySupportedSamples(
  renderer: THREE.WebGLRenderer,
  useHalfFloat: boolean,
  isSoftwareGl: boolean,
): number {
  if (!renderer.capabilities.isWebGL2 || isSoftwareGl) return 0;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const internalFmt = useHalfFloat ? gl.RGBA16F : gl.RGBA8;
  try {
    const supported = gl.getInternalformatParameter(
      gl.RENDERBUFFER,
      internalFmt,
      gl.SAMPLES,
    ) as Int32Array | null;
    if (supported && supported.length > 0) {
      for (let i = 0; i < supported.length; i++) {
        if (supported[i] <= 4) return supported[i];
      }
    }
  } catch {
    // Fallback cleanly to non-MSAA RT
  }
  return 0;
}

function isMirrorInCameraFrustum(
  pm: PlanarMirrorEntry,
  cameraPos: THREE.Vector3,
  projScreenMatrix: THREE.Matrix4,
  frustum: THREE.Frustum,
): boolean {
  if (!pm.mesh.visible) return false;
  if (pm.hostMesh && !pm.hostMesh.visible) return false;

  // Back-facing / edge-on plane rejection
  _mView.subVectors(pm.worldPos, cameraPos);
  if (_mView.dot(pm.worldNorm) >= -1e-4) return false;

  // Tight plane AABB vs camera frustum check
  if (!frustum.intersectsBox(pm.worldBox)) return false;

  // Exact 4-corner homogeneous clip-space frustum rejection (Cohen-Sutherland 6-plane half-space bitmask)
  let outAll = 0b111111;
  for (let ci = 0; ci < 4; ci++) {
    const wc = pm.worldCorners[ci];
    _mCorner.set(wc.x, wc.y, wc.z, 1).applyMatrix4(projScreenMatrix);
    const x = _mCorner.x;
    const y = _mCorner.y;
    const z = _mCorner.z;
    const w = _mCorner.w;
    let out = 0;
    if (x < -w) out |= 1;
    if (x > w) out |= 2;
    if (y < -w) out |= 4;
    if (y > w) out |= 8;
    if (z < -w) out |= 16;
    if (z > w) out |= 32;
    outAll &= out;
    if (outAll === 0) return true;
  }

  return outAll === 0;
}

export function createPlanarMirrors(opts: PlanarMirrorsOptions): PlanarMirrorsController {
  const {
    roomRoot,
    renderer,
    rtWidth,
    rtHeight,
    isSoftwareGl,
    vanityMirrorTransform,
  } = opts;
  const planarMirrors: PlanarMirrorEntry[] = [];

  // The glass samples only its portion of the virtual camera, not the entire
  // reflection target. Match scene pixel density before cropping to that portion.
  // Limit ultra-wide / high-DPR buffers; software has a lower fill budget.
  const maxDim = Math.min(renderer.capabilities.maxTextureSize, isSoftwareGl ? 1600 : 2560);
  let virtualSize = computeMirrorDimensions(rtWidth, rtHeight, maxDim);
  const supportsHalfFloat = false;
  const mirrorSamples = querySupportedSamples(renderer, supportsHalfFloat, true);

  function createPlanarMirror(cfg: PlanarMirrorConfig) {
    const rt = new THREE.WebGLRenderTarget(16, 16, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: supportsHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      samples: mirrorSamples,
      stencilBuffer: false,
      resolveDepthBuffer: false,
      resolveStencilBuffer: false,
    });
    const texMatrix = new THREE.Matrix4();
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: rt.texture },
        uTextureMatrix: { value: texMatrix },
        uCornerR: { value: cfg.cornerR || 0.0 },
        uAspect: { value: cfg.w / cfg.h },
      },
      vertexShader: /* glsl */ `
        uniform mat4 uTextureMatrix;
        varying vec4 vMirrorCoord;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vMirrorCoord = uTextureMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform float uCornerR;
        uniform float uAspect;
        varying vec4 vMirrorCoord;
        varying vec2 vUv;
        void main() {
          if (uCornerR > 0.001) {
            vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
            vec2 b = vec2(uAspect * 0.5, 0.5) - vec2(uCornerR);
            vec2 q = abs(p) - b;
            float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uCornerR;
            if (d > 0.0) discard;
          }
          // tDiffuse is in linear space (rendered to offscreen RT), output stays linear for main colorRT -> postMat sRGB encode
          vec3 refl = texture2DProj(tDiffuse, vMirrorCoord).rgb;
          float edge = smoothstep(0.0, 0.04, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)));
          vec3 col = mix(vec3(0.89, 0.87, 0.95), refl, 0.93) * (0.95 + 0.05 * edge);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      side: THREE.FrontSide,
    });

    const geo = new THREE.PlaneGeometry(cfg.w, cfg.h);
    const mesh = new THREE.Mesh(geo, mat);
    const basis = new THREE.Matrix4().makeBasis(cfg.R, cfg.U, cfg.N);
    mesh.quaternion.setFromRotationMatrix(basis);
    mesh.position.copy(cfg.center).addScaledVector(cfg.N, cfg.frontOffset || 0.0);
    roomRoot.add(mesh);
    mesh.updateMatrixWorld(true);
    mesh.matrixAutoUpdate = false;

    const worldPos = new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld);
    const worldNorm = new THREE.Vector3(0, 0, 1)
      .applyMatrix4(new THREE.Matrix4().extractRotation(mesh.matrixWorld))
      .normalize();
    const worldSphere = new THREE.Sphere(
      worldPos.clone(),
      Math.hypot(cfg.w, cfg.h) * 0.5 + 0.05,
    );

    const halfW = cfg.w * 0.5;
    const halfH = cfg.h * 0.5;
    const worldCorners: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3] = [
      new THREE.Vector3(-halfW, -halfH, 0).applyMatrix4(mesh.matrixWorld),
      new THREE.Vector3(halfW, -halfH, 0).applyMatrix4(mesh.matrixWorld),
      new THREE.Vector3(halfW, halfH, 0).applyMatrix4(mesh.matrixWorld),
      new THREE.Vector3(-halfW, halfH, 0).applyMatrix4(mesh.matrixWorld),
    ];
    const worldBox = new THREE.Box3().setFromPoints(worldCorners).expandByScalar(0.004);

    const vCam = new THREE.PerspectiveCamera();
    vCam.layers.enable(0);
    vCam.layers.enable(1); // Show full Mita (head, face, eyes, hair) in mirrors

    const hostMesh = cfg.hostName ? roomRoot.getObjectByName(cfg.hostName) ?? null : null;

    planarMirrors.push({
      mesh,
      hostMesh,
      rt,
      texMatrix,
      vCam,
      geo,
      mat,
      worldPos,
      worldNorm,
      worldSphere,
      worldBox,
      worldCorners,
      halfW,
      halfH,
      wasCulled: true,
    });
  }

  function transformMirrorCfg(
    cfg: PlanarMirrorConfig,
    xform?: THREE.Matrix4,
  ): PlanarMirrorConfig {
    if (!xform) return cfg;
    const rotMat = new THREE.Matrix4().extractRotation(xform);
    return {
      ...cfg,
      center: cfg.center.clone().applyMatrix4(xform),
      R: cfg.R.clone().applyMatrix4(rotMat).normalize(),
      U: cfg.U.clone().applyMatrix4(rotMat).normalize(),
      N: cfg.N.clone().applyMatrix4(rotMat).normalize(),
    };
  }

  // Vanity table mirror (mesh_184)
  createPlanarMirror(
    transformMirrorCfg(
      {
        hostName: 'mesh_184',
        center: new THREE.Vector3(-0.2103, 0.9717, -2.3375),
        frontOffset: 0.018,
        w: 0.292,
        h: 0.422,
        R: new THREE.Vector3(1.0, 0.0, -0.00025),
        U: new THREE.Vector3(-0.00007, 0.96069, -0.27763),
        N: new THREE.Vector3(0.00024, 0.27763, 0.96069),
        cornerR: 0.006,
      },
      vanityMirrorTransform,
    ),
  );

  let mirrorCacheValid = false;
  let culledPoseValid = false;
  const lastCamMatrixElements = new Float32Array(16);
  const lastCulledCamMatrixElements = new Float32Array(16);
  let lastCamFov = -1;
  let lastCulledCamFov = -1;

  function matchesCachedCamera(
    camera: THREE.PerspectiveCamera,
    cachedElems: Float32Array,
    cachedFov: number,
    eps: number,
  ): boolean {
    if (Math.abs(camera.fov - cachedFov) >= 1e-4) return false;
    const elems = camera.matrixWorld.elements;
    for (let eIdx = 0; eIdx < 16; eIdx++) {
      if (Math.abs(elems[eIdx] - cachedElems[eIdx]) > eps) {
        return false;
      }
    }
    return true;
  }

  function writeCachedCamera(
    camera: THREE.PerspectiveCamera,
    targetElems: Float32Array,
  ) {
    const elems = camera.matrixWorld.elements;
    for (let eIdx = 0; eIdx < 16; eIdx++) {
      targetElems[eIdx] = elems[eIdx];
    }
  }

  return {
    resize(newRtWidth: number, newRtHeight: number) {
      virtualSize = computeMirrorDimensions(newRtWidth, newRtHeight, maxDim);
      for (let i = 0; i < planarMirrors.length; i++) {
        planarMirrors[i].wasCulled = true;
      }
      mirrorCacheValid = false;
      culledPoseValid = false;
    },
    invalidate() {
      mirrorCacheValid = false;
      culledPoseValid = false;
    },
    isAnyMirrorInFrustum(camera: THREE.PerspectiveCamera): boolean {
      if (planarMirrors.length === 0) return false;
      camera.updateMatrixWorld();
      if (
        culledPoseValid &&
        matchesCachedCamera(camera, lastCulledCamMatrixElements, lastCulledCamFov, 1e-5)
      ) {
        return false;
      }
      if (
        mirrorCacheValid &&
        matchesCachedCamera(camera, lastCamMatrixElements, lastCamFov, 1e-5)
      ) {
        for (let i = 0; i < planarMirrors.length; i++) {
          if (!planarMirrors[i].wasCulled) return true;
        }
        return false;
      }
      _mCamPos.setFromMatrixPosition(camera.matrixWorld);
      _mProjScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      _mFrustum.setFromProjectionMatrix(_mProjScreen);
      for (let i = 0; i < planarMirrors.length; i++) {
        if (isMirrorInCameraFrustum(planarMirrors[i], _mCamPos, _mProjScreen, _mFrustum)) {
          return true;
        }
      }
      return false;
    },
    render(
      r: THREE.WebGLRenderer,
      scene: THREE.Scene,
      camera: THREE.PerspectiveCamera,
      forceDynamic = false,
      onBeforeRender?: () => void,
      onAfterRender?: () => void,
      isCameraFlying = false,
    ) {
      if (planarMirrors.length === 0) return;
      camera.updateMatrixWorld();

      // Skip redundant mirror re-renders on stationary/sub-pixel frames, keeping separate culled-pose tracking.
      // When every mirror is proven outside the current camera frustum, off-screen prop animation cannot enter it.
      if (
        culledPoseValid &&
        matchesCachedCamera(camera, lastCulledCamMatrixElements, lastCulledCamFov, 1e-5)
      ) {
        return;
      }
      if (!forceDynamic && mirrorCacheValid && isCameraFlying) {
        return;
      }
      const matEps = 0.024;
      if (
        !forceDynamic &&
        mirrorCacheValid &&
        matchesCachedCamera(camera, lastCamMatrixElements, lastCamFov, matEps)
      ) {
        return;
      }

      _mCamPos.setFromMatrixPosition(camera.matrixWorld);
      _mProjScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      _mFrustum.setFromProjectionMatrix(_mProjScreen);

      let prevTarget: THREE.WebGLRenderTarget | null = null;
      let prevShadowAuto = false;
      let didRenderAny = false;

      try {
        for (let i = 0; i < planarMirrors.length; i++) {
          const pm = planarMirrors[i];

          // Frustum & orientation culling: skip off-screen, back-facing, or hidden mirrors before any reflection setup/draw
          if (!isMirrorInCameraFrustum(pm, _mCamPos, _mProjScreen, _mFrustum)) {
            pm.wasCulled = true;
            continue;
          }

          const mPos = pm.worldPos;
          const mNorm = pm.worldNorm;

          _mView.subVectors(mPos, _mCamPos).reflect(mNorm).negate().add(mPos);

          _mRot.extractRotation(camera.matrixWorld);
          _mLook.set(0, 0, -1).applyMatrix4(_mRot).add(_mCamPos);
          _mTarget.subVectors(mPos, _mLook).reflect(mNorm).negate().add(mPos);

          _mUp.set(0, 1, 0).applyMatrix4(_mRot).reflect(mNorm);

          const vc = pm.vCam;
          vc.position.copy(_mView);
          vc.up.copy(_mUp);
          vc.lookAt(_mTarget);
          vc.far = camera.far;
          vc.updateMatrixWorld();
          vc.matrixWorldInverse.copy(vc.matrixWorld).invert();
          vc.projectionMatrix.copy(camera.projectionMatrix);

          pm.texMatrix.set(
            0.5, 0.0, 0.0, 0.5,
            0.0, 0.5, 0.0, 0.5,
            0.0, 0.0, 0.5, 0.5,
            0.0, 0.0, 0.0, 1.0,
          );
          pm.texMatrix.multiply(vc.projectionMatrix);
          pm.texMatrix.multiply(vc.matrixWorldInverse);
          pm.texMatrix.multiply(pm.mesh.matrixWorld);

          // Project the glass into the uncropped reflected view to find its on-screen pixel bounds.
          let allInFront = true;
          let minU = Infinity;
          let maxU = -Infinity;
          let minV = Infinity;
          let maxV = -Infinity;
          for (let ci = 0; ci < 4; ci++) {
            const cx = ci === 0 || ci === 3 ? -pm.halfW : pm.halfW;
            const cy = ci < 2 ? -pm.halfH : pm.halfH;
            _mCorner.set(cx, cy, 0, 1).applyMatrix4(pm.texMatrix);
            if (_mCorner.w <= 0.001) {
              allInFront = false;
              break;
            }
            const u = _mCorner.x / _mCorner.w;
            const v = _mCorner.y / _mCorner.w;
            if (u < minU) minU = u;
            if (u > maxU) maxU = u;
            if (v < minV) minV = v;
            if (v > maxV) maxV = v;
          }

          if (allInFront && (maxU <= 0 || minU >= 1 || maxV <= 0 || minV >= 1)) {
            pm.wasCulled = true;
            continue;
          }

          const { width: fullW, height: fullH } = virtualSize;
          const crop = allInFront
            ? computeMirrorCrop(fullW, fullH, minU, maxU, minV, maxV)
            : computeMirrorCrop(fullW, fullH);
          const rtW = allocationSize(crop.width, pm.rt.width, fullW);
          const rtH = allocationSize(crop.height, pm.rt.height, fullH);
          pm.rt.setSize(rtW, rtH);
          // Map the crop into the allocated target. Its unused bucket space
          // stays outside the scissor and is never sampled. Crop in clip space
          // before applying the oblique near plane so that plane uses this frustum.
          _mCrop.set(
            fullW / rtW, 0, 0, (fullW - 2 * crop.x) / rtW - 1,
            0, fullH / rtH, 0, (fullH - 2 * crop.y) / rtH - 1,
            0, 0, 1, 0,
            0, 0, 0, 1,
          );
          vc.projectionMatrix.premultiply(_mCrop);
          pm.texMatrix.set(
            0.5, 0, 0, 0.5,
            0, 0.5, 0, 0.5,
            0, 0, 0.5, 0.5,
            0, 0, 0, 1,
          ).multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse).multiply(pm.mesh.matrixWorld);
          pm.rt.scissor.set(0, 0, crop.width, crop.height);
          pm.rt.scissorTest = true;

          pm.wasCulled = false;

          if (!didRenderAny) {
            prevTarget = r.getRenderTarget();
            prevShadowAuto = r.shadowMap.autoUpdate;
            r.shadowMap.autoUpdate = false;
            didRenderAny = true;
            onBeforeRender?.();
          }

          // Oblique near-plane clipping (Lengyel)
          _mClipPlane.setFromNormalAndCoplanarPoint(mNorm, mPos);
          _mClipPlane.applyMatrix4(vc.matrixWorldInverse);
          _mClipVec.set(
            _mClipPlane.normal.x,
            _mClipPlane.normal.y,
            _mClipPlane.normal.z,
            _mClipPlane.constant,
          );
          const proj = vc.projectionMatrix;
          _mQ.x = (Math.sign(_mClipVec.x) + proj.elements[8]) / proj.elements[0];
          _mQ.y = (Math.sign(_mClipVec.y) + proj.elements[9]) / proj.elements[5];
          _mQ.z = -1.0;
          _mQ.w = (1.0 + proj.elements[10]) / proj.elements[14];
          _mClipVec.multiplyScalar(2.0 / _mClipVec.dot(_mQ));
          proj.elements[2] = _mClipVec.x;
          proj.elements[6] = _mClipVec.y;
          proj.elements[10] = _mClipVec.z + 1.0 - 0.003;
          proj.elements[14] = _mClipVec.w;
          vc.projectionMatrixInverse.copy(proj).invert();

          pm.mesh.visible = false;
          if (pm.hostMesh) pm.hostMesh.visible = false;
          r.setRenderTarget(pm.rt);
          if (!r.autoClear) r.clear();
          r.render(scene, vc);
          if (pm.hostMesh) pm.hostMesh.visible = true;
          pm.mesh.visible = true;
        }
      } finally {
        if (didRenderAny) {
          onAfterRender?.();
          r.shadowMap.autoUpdate = prevShadowAuto;
          r.setRenderTarget(prevTarget);
        }
      }

      if (didRenderAny) {
        writeCachedCamera(camera, lastCamMatrixElements);
        lastCamFov = camera.fov;
        mirrorCacheValid = true;
        culledPoseValid = false;
      } else {
        writeCachedCamera(camera, lastCulledCamMatrixElements);
        lastCulledCamFov = camera.fov;
        culledPoseValid = true;
      }
    },
    async warmUp(
      r: THREE.WebGLRenderer,
      scene: THREE.Scene,
      camera: THREE.PerspectiveCamera,
    ) {
      if (planarMirrors.length === 0) return;
      const rAny = r as THREE.WebGLRenderer & {
        compileAsync?: (
          obj: THREE.Object3D,
          cam: THREE.Camera,
          targetScene?: THREE.Scene,
        ) => Promise<THREE.Object3D>;
      };

      const prevTarget = r.getRenderTarget();
      const prevShadowAuto = r.shadowMap.autoUpdate;

      try {
        for (let i = 0; i < planarMirrors.length; i++) {
          const pm = planarMirrors[i];

          // 1. Pre-compile the projective rounded-corner mirror ShaderMaterial regardless of camera frustum
          if (typeof rAny.compileAsync === 'function') {
            try {
              await rAny.compileAsync(pm.mesh, camera, scene);
            } catch {
              r.compile(pm.mesh, camera, scene);
            }
          } else {
            r.compile(pm.mesh, camera, scene);
          }

          if (i + 1 < planarMirrors.length) {
            await new Promise<void>((resolve) => {
              if (typeof window !== 'undefined') window.setTimeout(resolve, 0);
              else setTimeout(resolve, 0);
            });
          }

          if (isSoftwareGl) continue;

          // 2. Synthesize a mirror-facing virtual reflection camera + oblique near-plane clip and
          //    execute a tiny 16x16 scissored pass into pm.rt so the 4x-MSAA HalfFloat FBO,
          //    resolve target, and Layer 0+1 reflection shaders are 100% warm before the user turns toward the mirror.
          const mPos = pm.worldPos;
          const mNorm = pm.worldNorm;
          const vc = pm.vCam;
          vc.fov = camera.fov;
          vc.aspect = camera.aspect;
          vc.near = camera.near;
          vc.far = camera.far;
          vc.updateProjectionMatrix();

          // Reflected virtual camera sits behind the mirror looking out along mNorm
          vc.position.copy(mPos).addScaledVector(mNorm, -1.15);
          vc.up.set(0, 1, 0);
          vc.lookAt(mPos);
          vc.updateMatrixWorld();
          vc.matrixWorldInverse.copy(vc.matrixWorld).invert();

          _mClipPlane.setFromNormalAndCoplanarPoint(mNorm, mPos);
          _mClipPlane.applyMatrix4(vc.matrixWorldInverse);
          _mClipVec.set(
            _mClipPlane.normal.x,
            _mClipPlane.normal.y,
            _mClipPlane.normal.z,
            _mClipPlane.constant,
          );
          const proj = vc.projectionMatrix;
          _mQ.x = (Math.sign(_mClipVec.x) + proj.elements[8]) / proj.elements[0];
          _mQ.y = (Math.sign(_mClipVec.y) + proj.elements[9]) / proj.elements[5];
          _mQ.z = -1.0;
          _mQ.w = (1.0 + proj.elements[10]) / proj.elements[14];
          _mClipVec.multiplyScalar(2.0 / _mClipVec.dot(_mQ));
          proj.elements[2] = _mClipVec.x;
          proj.elements[6] = _mClipVec.y;
          proj.elements[10] = _mClipVec.z + 1.0 - 0.003;
          proj.elements[14] = _mClipVec.w;
          vc.projectionMatrixInverse.copy(proj).invert();

          pm.texMatrix.set(
            0.5, 0.0, 0.0, 0.5,
            0.0, 0.5, 0.0, 0.5,
            0.0, 0.0, 0.5, 0.5,
            0.0, 0.0, 0.0, 1.0,
          );
          pm.texMatrix.multiply(vc.projectionMatrix);
          pm.texMatrix.multiply(vc.matrixWorldInverse);
          pm.texMatrix.multiply(pm.mesh.matrixWorld);

          const warmW = Math.min(16, pm.rt.width);
          const warmH = Math.min(16, pm.rt.height);
          pm.rt.scissor.set(0, 0, warmW, warmH);
          pm.rt.scissorTest = true;

          r.shadowMap.autoUpdate = false;
          pm.mesh.visible = false;
          if (pm.hostMesh) pm.hostMesh.visible = false;
          try {
            r.setRenderTarget(pm.rt);
            if (!r.autoClear) r.clear();
            r.render(scene, vc);
          } finally {
            if (pm.hostMesh) pm.hostMesh.visible = true;
            pm.mesh.visible = true;
            pm.rt.scissorTest = false;
          }
        }
      } finally {
        r.shadowMap.autoUpdate = prevShadowAuto;
        r.setRenderTarget(prevTarget);
        mirrorCacheValid = false;
        culledPoseValid = false;
        lastCamFov = -1;
      }
    },
    dispose() {
      planarMirrors.forEach((pm) => {
        pm.rt.dispose();
        pm.geo.dispose();
        pm.mat.dispose();
        roomRoot.remove(pm.mesh);
      });
    },
  };
}
