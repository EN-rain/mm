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
  halfW: number;
  halfH: number;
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
  render: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    forceDynamic?: boolean,
  ) => void;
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

function computeMirrorDimensions(rtWidth: number, rtHeight: number, maxDim: number) {
  const w = Math.max(1, Math.floor(rtWidth));
  const h = Math.max(1, Math.floor(rtHeight));
  const longest = Math.max(w, h);
  const scale = longest > maxDim ? maxDim / longest : 1;
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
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

  const maxDim = isSoftwareGl ? 640 : 1024;
  const supportsHalfFloat =
    !isSoftwareGl &&
    renderer.capabilities.isWebGL2 &&
    (renderer.extensions.has('EXT_color_buffer_half_float') ||
      renderer.extensions.has('EXT_color_buffer_float'));
  const mirrorSamples = querySupportedSamples(renderer, supportsHalfFloat, isSoftwareGl);
  const initialSize = computeMirrorDimensions(rtWidth, rtHeight, maxDim);

  function createPlanarMirror(cfg: PlanarMirrorConfig) {
    const rt = new THREE.WebGLRenderTarget(initialSize.width, initialSize.height, {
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
      halfW: cfg.w * 0.5,
      halfH: cfg.h * 0.5,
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
  const lastCamMatrixElements = new Float32Array(16);
  let lastCamFov = -1;

  return {
    resize(newRtWidth: number, newRtHeight: number) {
      const next = computeMirrorDimensions(newRtWidth, newRtHeight, maxDim);
      for (let i = 0; i < planarMirrors.length; i++) {
        planarMirrors[i].rt.setSize(next.width, next.height);
      }
      mirrorCacheValid = false;
    },
    invalidate() {
      mirrorCacheValid = false;
    },
    render(
      r: THREE.WebGLRenderer,
      scene: THREE.Scene,
      camera: THREE.PerspectiveCamera,
      forceDynamic = false,
    ) {
      if (planarMirrors.length === 0) return;
      camera.updateMatrixWorld();

      const matEps = isSoftwareGl ? 1e-4 : 1e-5;
      if (!forceDynamic && mirrorCacheValid && Math.abs(camera.fov - lastCamFov) < 1e-4) {
        const elems = camera.matrixWorld.elements;
        let sameMatrix = true;
        for (let eIdx = 0; eIdx < 16; eIdx++) {
          if (Math.abs(elems[eIdx] - lastCamMatrixElements[eIdx]) > matEps) {
            sameMatrix = false;
            break;
          }
        }
        if (sameMatrix) return;
      }

      _mCamPos.setFromMatrixPosition(camera.matrixWorld);
      _mProjScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      _mFrustum.setFromProjectionMatrix(_mProjScreen);

      let prevTarget: THREE.WebGLRenderTarget | null = null;
      let prevShadowAuto = false;
      let didRenderAny = false;

      for (let i = 0; i < planarMirrors.length; i++) {
        const pm = planarMirrors[i];
        const mPos = pm.worldPos;
        const mNorm = pm.worldNorm;

        // Skip mirrors facing away from camera OR completely outside the camera frustum
        _mView.subVectors(mPos, _mCamPos);
        if (_mView.dot(mNorm) > 0) continue;
        if (!_mFrustum.intersectsSphere(pm.worldSphere)) continue;

        _mView.reflect(mNorm).negate();
        _mView.add(mPos);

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

        // Compute tight screen-space scissor bounds of the mirror quad so high-res MSAA only shades visible mirror pixels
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

        if (allInFront) {
          if (maxU <= 0 || minU >= 1 || maxV <= 0 || minV >= 1) continue;
          const rtW = pm.rt.width;
          const rtH = pm.rt.height;
          const pad = 16;
          const sx = Math.max(0, Math.floor(Math.max(0, minU) * rtW) - pad);
          const sy = Math.max(0, Math.floor(Math.max(0, minV) * rtH) - pad);
          const ex = Math.min(rtW, Math.ceil(Math.min(1, maxU) * rtW) + pad);
          const ey = Math.min(rtH, Math.ceil(Math.min(1, maxV) * rtH) + pad);
          if (ex <= sx || ey <= sy) continue;
          pm.rt.scissor.set(sx, sy, ex - sx, ey - sy);
          pm.rt.scissorTest = true;
        } else {
          pm.rt.scissorTest = false;
        }

        if (!didRenderAny) {
          prevTarget = r.getRenderTarget();
          prevShadowAuto = r.shadowMap.autoUpdate;
          r.shadowMap.autoUpdate = false;
          didRenderAny = true;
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

        pm.mesh.visible = false;
        if (pm.hostMesh) pm.hostMesh.visible = false;
        r.setRenderTarget(pm.rt);
        r.clear();
        r.render(scene, vc);
        if (pm.hostMesh) pm.hostMesh.visible = true;
        pm.mesh.visible = true;
      }

      if (didRenderAny) {
        r.shadowMap.autoUpdate = prevShadowAuto;
        r.setRenderTarget(prevTarget);
      }
      const elems = camera.matrixWorld.elements;
      for (let eIdx = 0; eIdx < 16; eIdx++) {
        lastCamMatrixElements[eIdx] = elems[eIdx];
      }
      lastCamFov = camera.fov;
      mirrorCacheValid = true;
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
