import * as THREE from 'three';
import { createGltfLoader } from './gltfLoaderFactory';
import { linearHex } from './colorUtils';
import { computePhoneMobileFraming } from './mobileCamera';
import {
  CONTACT_INFO,
  SOCIAL_CONTACTS,
  copyTextSafely,
  triggerAnchorNavigation,
} from '../config/contacts';
import type { MeshNormalEntry } from '../types/scene';

export interface PhoneRigController {
  group: THREE.Group;
  setOpen: (isOpen: boolean) => void;
  isOpen: () => boolean;
  getProgress: () => number;
  showToast: (message: string) => void;
  update: (nowSec: number, dt: number) => void;
  handlePointerUp: (clientX: number, clientY: number) => boolean;
  handlePointerMove: (clientX: number, clientY: number) => boolean;
  hitBody: (clientX: number, clientY: number) => boolean;
  dispose: () => void;
}

interface PhoneRigOptions {
  camera: THREE.PerspectiveCamera;
  domElement: HTMLCanvasElement;
  maxAniso: number;
  normalMaskMat?: THREE.Material;
  meshEntries?: MeshNormalEntry[];
  normalPassHidden?: THREE.Object3D[];
  onDismiss?: () => void;
  onOpenLetterPrompt?: () => void;
  getBaseFov?: () => number;
  getViewportSize?: () => { width: number; height: number };
  loadingManager?: THREE.LoadingManager;
  onAssetReady?: (root: THREE.Group) => void;
}

function pRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function createPhoneRig(opts: PhoneRigOptions): PhoneRigController {
  const {
    camera,
    domElement,
    maxAniso,
    normalMaskMat,
    meshEntries,
    normalPassHidden,
    onOpenLetterPrompt,
    getBaseFov,
    getViewportSize,
    loadingManager,
    onAssetReady,
  } = opts;

  const phoneRigGroup = new THREE.Group();
  phoneRigGroup.visible = false;
  camera.add(phoneRigGroup);

  // 2x Retina backing store (1024x2048) for razor-sharp typography on angled 3D screen
  const CANVAS_SCALE = 2;
  const LOGICAL_W = 512;
  const LOGICAL_H = 1024;
  const phoneCanvas = document.createElement('canvas');
  phoneCanvas.width = LOGICAL_W * CANVAS_SCALE;
  phoneCanvas.height = LOGICAL_H * CANVAS_SCALE;
  const pctx = phoneCanvas.getContext('2d')!;
  const phoneTex = new THREE.CanvasTexture(phoneCanvas);
  const useMipmaps = maxAniso > 1;
  phoneTex.colorSpace = THREE.SRGBColorSpace;
  phoneTex.anisotropy = Math.min(maxAniso, 16);
  phoneTex.minFilter = useMipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  phoneTex.magFilter = THREE.LinearFilter;
  phoneTex.generateMipmaps = useMipmaps;

  let phoneHoverIdx = -1;
  let needsRedrawOnOpen = false;
  let phoneToast = '';
  let phoneToastUntil = 0;
  let lastPhoneMinuteKey = '';
  let lastPhoneToastVisible = false;
  let phoneTarget = 0.0;
  let phoneProgress = 0.0;
  let disposed = false;
  const initialCameraFov = camera.fov;
  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  const disposableTexs: THREE.Texture[] = [];
  const addedNormalEntries: MeshNormalEntry[] = [];
  const addedNormalHidden: THREE.Object3D[] = [];

  const registerForegroundMaskMesh = (mesh: THREE.Mesh, isArray: boolean, litMats: THREE.Material[]) => {
    if (!normalMaskMat || !meshEntries) return;
    const entry: MeshNormalEntry = {
      mesh,
      isArray,
      litMats,
      normalMats: litMats.map(() => normalMaskMat),
      visibilityRoot: phoneRigGroup,
    };
    meshEntries.push(entry);
    addedNormalEntries.push(entry);
  };

  const registerNormalHiddenObj = (obj: THREE.Object3D) => {
    if (!normalPassHidden) return;
    normalPassHidden.push(obj);
    addedNormalHidden.push(obj);
  };

  function drawPhoneScreen(nowSec: number) {
    const W = LOGICAL_W;
    const H = LOGICAL_H;

    pctx.setTransform(CANVAS_SCALE, 0, 0, CANVAS_SCALE, 0, 0);
    pctx.textBaseline = 'alphabetic';

    // 60% Dominant Neutral Canvas — clean warm editorial paper
    pctx.fillStyle = '#faf6f2';
    pctx.fillRect(0, 0, W, H);

    // 1. Minimal Status Bar & Dynamic Island Cutout
    pRoundRect(pctx, W * 0.5 - 52, 20, 104, 24, 12);
    pctx.fillStyle = '#18101b';
    pctx.fill();

    const d = new Date();
    const hh = d.getHours() % 12 || 12;
    const mm = String(d.getMinutes()).padStart(2, '0');
    pctx.textAlign = 'left';
    pctx.fillStyle = '#241421';
    pctx.font = '600 21px "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.fillText(`${hh}:${mm}`, 36, 40);

    for (let b = 0; b < 4; b++) {
      const bh = 7 + b * 3.3;
      pctx.fillStyle = b < 3 ? '#241421' : 'rgba(36, 20, 33, 0.22)';
      pctx.fillRect(W - 114 + b * 7, 39 - bh, 4.5, bh);
    }

    pctx.strokeStyle = '#241421';
    pctx.lineWidth = 2;
    pRoundRect(pctx, W - 76, 22, 40, 19, 5);
    pctx.stroke();
    pctx.fillStyle = '#241421';
    pRoundRect(pctx, W - 72, 26, 29, 11, 2.5);
    pctx.fill();
    pctx.fillRect(W - 34, 28, 3, 7);

    // 2. Clean Editorial Header (zero redundant filler copy)
    const padX = 40;
    const contentW = W - padX * 2;

    pctx.fillStyle = '#241421';
    pctx.font = '400 44px Georgia, "Times New Roman", serif';
    pctx.fillText('Get in touch.', padX, 124);

    // Top structural hairline
    pctx.fillStyle = 'rgba(36, 20, 33, 0.16)';
    pctx.fillRect(padX, 152, contentW, 1);

    // 3. Row 0 — Phone Number (unboxed editorial row)
    const r0Y = 166;
    const r0H = 104;
    const isR0Hov = phoneHoverIdx === 0;
    if (isR0Hov) {
      pRoundRect(pctx, padX - 14, r0Y, contentW + 28, r0H, 12);
      pctx.fillStyle = '#f1e8e0';
      pctx.fill();
    }

    pctx.fillStyle = '#7e6376';
    pctx.font = '500 15px "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.fillText('Phone', padX, r0Y + 32);

    pctx.textAlign = 'right';
    pctx.fillStyle = isR0Hov ? '#241421' : '#9c8395';
    pctx.font = '500 14.5px "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.fillText(isR0Hov ? 'Copy ↗' : 'Copy', padX + contentW, r0Y + 32);
    pctx.textAlign = 'left';

    pctx.fillStyle = '#241421';
    pctx.font = '600 30px "Manrope", "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.fillText(CONTACT_INFO.phoneDisplay, padX, r0Y + 78);

    pctx.fillStyle = 'rgba(36, 20, 33, 0.12)';
    pctx.fillRect(padX, r0Y + r0H + 8, contentW, 1);

    // 4. Row 1 — Email Address (unboxed editorial row)
    const r1Y = 286;
    const r1H = 104;
    const isR1Hov = phoneHoverIdx === 1;
    if (isR1Hov) {
      pRoundRect(pctx, padX - 14, r1Y, contentW + 28, r1H, 12);
      pctx.fillStyle = '#f1e8e0';
      pctx.fill();
    }

    pctx.fillStyle = '#7e6376';
    pctx.font = '500 15px "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.fillText('Email', padX, r1Y + 32);

    pctx.textAlign = 'right';
    pctx.fillStyle = isR1Hov ? '#241421' : '#9c8395';
    pctx.font = '500 14.5px "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.fillText(isR1Hov ? 'Copy ↗' : 'Copy', padX + contentW, r1Y + 32);
    pctx.textAlign = 'left';

    pctx.fillStyle = '#241421';
    pctx.font = '600 22px "Manrope", "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.fillText(CONTACT_INFO.email, padX, r1Y + 76);

    pctx.fillStyle = 'rgba(36, 20, 33, 0.12)';
    pctx.fillRect(padX, r1Y + r1H + 8, contentW, 1);

    // 5. Clean Unboxed Socials List with crisp official SVG brand icons
    const socialStartY = 414;
    const socialRowH = 66;
    const iconSize = 22;

    SOCIAL_CONTACTS.forEach((item, i) => {
      const sy = socialStartY + i * socialRowH;
      const isSocialHov = phoneHoverIdx === 3 + i;
      if (isSocialHov) {
        pRoundRect(pctx, padX - 14, sy + 4, contentW + 28, socialRowH - 8, 12);
        pctx.fillStyle = '#f1e8e0';
        pctx.fill();
      }

      // Crisp 24x24 official brand SVG icon rendered via Path2D at 2x Retina scale
      pctx.save();
      pctx.translate(padX, sy + (socialRowH - iconSize) * 0.5);
      pctx.scale(iconSize / 24, iconSize / 24);
      pctx.fillStyle = '#241421';
      pctx.fill(new Path2D(item.iconPath));
      pctx.restore();

      pctx.fillStyle = '#241421';
      pctx.font = '600 20.5px "Manrope", "DM Sans", "Segoe UI", system-ui, sans-serif';
      pctx.fillText(item.label, padX + iconSize + 14, sy + 40);

      pctx.textAlign = 'right';
      pctx.fillStyle = isSocialHov ? '#241421' : '#7a6073';
      pctx.font = '500 17px "DM Sans", "Segoe UI", system-ui, sans-serif';
      const rightLabel =
        item.actionType === 'copy' ? item.handle : `${item.handle}  ↗`;
      pctx.fillText(rightLabel, padX + contentW, sy + 40);
      pctx.textAlign = 'left';

      if (i < SOCIAL_CONTACTS.length - 1) {
        pctx.fillStyle = 'rgba(36, 20, 33, 0.09)';
        pctx.fillRect(padX, sy + socialRowH, contentW, 1);
      }
    });

    // 6. Single Dominant Primary Action: Send a Letter
    const r2Y = 716;
    const r2H = 104;
    const isR2Hov = phoneHoverIdx === 2;
    pRoundRect(pctx, padX, r2Y, contentW, r2H, 16);
    pctx.fillStyle = isR2Hov ? '#3c2137' : '#261523';
    pctx.fill();

    pctx.fillStyle = '#faf6f2';
    pctx.font = '400 27px Georgia, "Times New Roman", serif';
    pctx.fillText('Send a Letter', padX + 26, r2Y + 48);

    pctx.fillStyle = '#cbb7c6';
    pctx.font = '400 15.5px "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.fillText('Write a direct message', padX + 26, r2Y + 79);

    const arrowX = padX + contentW - 32 + (isR2Hov ? 4 : 0);
    const arrowY = r2Y + 52;
    pctx.strokeStyle = '#f2c6d4';
    pctx.lineWidth = 2.2;
    pctx.lineCap = 'round';
    pctx.lineJoin = 'round';
    pctx.beginPath();
    pctx.moveTo(arrowX - 18, arrowY);
    pctx.lineTo(arrowX, arrowY);
    pctx.moveTo(arrowX - 7, arrowY - 7);
    pctx.lineTo(arrowX, arrowY);
    pctx.lineTo(arrowX - 7, arrowY + 7);
    pctx.stroke();

    // 7. Quiet Unboxed Secondary Link: Resume PDF
    const r3Y = 856;
    const isR3Hov = phoneHoverIdx === 7;
    pctx.textAlign = 'center';
    pctx.fillStyle = isR3Hov ? '#8a2e46' : '#6e5668';
    pctx.font = '500 16.5px "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.fillText('View Resume (PDF)  ↗', W * 0.5, r3Y + 14);
    const resumeTextW = pctx.measureText('View Resume (PDF)  ↗').width;
    pctx.fillStyle = isR3Hov ? '#8a2e46' : 'rgba(110, 86, 104, 0.35)';
    pctx.fillRect(W * 0.5 - resumeTextW * 0.5, r3Y + 21, resumeTextW, 1.2);
    pctx.textAlign = 'left';

    // 8. Floating Feedback Toast (when tapped)
    if (phoneToast && nowSec < phoneToastUntil) {
      pRoundRect(pctx, padX, 906, contentW, 48, 10);
      pctx.fillStyle = '#261523';
      pctx.fill();
      pctx.fillStyle = '#faf6f2';
      pctx.font = '500 16px "DM Sans", "Segoe UI", system-ui, sans-serif';
      pctx.textAlign = 'center';
      pctx.fillText(phoneToast, W * 0.5, 936);
      pctx.textAlign = 'left';
    }

    // Minimal Bottom Home Bar
    pRoundRect(pctx, W * 0.5 - 82, H - 30, 164, 6.5, 3.25);
    pctx.fillStyle = 'rgba(36, 20, 33, 0.22)';
    pctx.fill();

    lastPhoneMinuteKey = `${hh}:${mm}`;
    lastPhoneToastVisible = Boolean(phoneToast && nowSec < phoneToastUntil);
    phoneTex.needsUpdate = true;
  }

  drawPhoneScreen(0);
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    void document.fonts.ready.then(() => {
      if (!disposed) drawPhoneScreen(performance.now() * 0.001);
    });
  }

  // Rounded-corner screen mesh
  const swP = 0.068;
  const shP = 0.142;
  const srP = 0.0082;
  const scrShape = new THREE.Shape();
  const hwP = swP * 0.5;
  const hhP = shP * 0.5;
  scrShape.moveTo(-hwP + srP, -hhP);
  scrShape.lineTo(hwP - srP, -hhP);
  scrShape.quadraticCurveTo(hwP, -hhP, hwP, -hhP + srP);
  scrShape.lineTo(hwP, hhP - srP);
  scrShape.quadraticCurveTo(hwP, hhP, hwP - srP, hhP);
  scrShape.lineTo(-hwP + srP, hhP);
  scrShape.quadraticCurveTo(-hwP, hhP, -hwP, hhP - srP);
  scrShape.lineTo(-hwP, -hhP + srP);
  scrShape.quadraticCurveTo(-hwP, -hhP, -hwP + srP, -hhP);

  const phoneScreenGeo = new THREE.ShapeGeometry(scrShape, 8);
  const psPos = phoneScreenGeo.attributes.position as THREE.BufferAttribute;
  const psUv = new Float32Array(psPos.count * 2);
  for (let i = 0; i < psPos.count; i++) {
    psUv[i * 2] = (psPos.getX(i) + hwP) / swP;
    psUv[i * 2 + 1] = (psPos.getY(i) + hhP) / shP;
  }
  phoneScreenGeo.setAttribute('uv', new THREE.BufferAttribute(psUv, 2));
  // Alpha = 0.0 tags screen pixels to bypass post-process shader (no bloom, tint, SSAO, or ink outlines)
  const phoneScreenMat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: phoneTex },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying vec2 vUv;
      void main() {
        vec4 texel = texture2D(uMap, vUv, -0.35);
        gl_FragColor = vec4(texel.rgb, 0.0);
      }
    `,
    transparent: false,
    blending: THREE.NoBlending,
    depthTest: true,
    depthWrite: true,
  });
  const phoneScreenMesh = new THREE.Mesh(phoneScreenGeo, phoneScreenMat);
  phoneScreenMesh.position.set(0.0, 0.0, 0.0047);
  phoneScreenMesh.layers.set(2);
  phoneRigGroup.layers.set(2);
  phoneRigGroup.add(phoneScreenMesh);
  registerForegroundMaskMesh(phoneScreenMesh, false, [phoneScreenMat]);

  // Share BackSide inverted-hull outline materials per thickness so Three.js compiles the shader once
  const outlineMatCache = new Map<string, THREE.MeshBasicMaterial>();
  const getSharedPhoneOutlineMat = (outlineThickness = 0.0018): THREE.MeshBasicMaterial => {
    const key = outlineThickness.toFixed(4);
    let outlineMat = outlineMatCache.get(key);
    if (!outlineMat) {
      outlineMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0x3b1829),
        side: THREE.BackSide,
      });
      outlineMat.customProgramCacheKey = () => `phone_outline_${key}`;
      outlineMat.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          transformed += normalize(normal) * ${key};`,
        );
      };
      outlineMatCache.set(key, outlineMat);
      disposableMats.push(outlineMat);
    }
    return outlineMat;
  };

  // Helper: add Layer-2 cel-shaded mesh with matching #3b1829 inverted-hull anime outline
  const addLayer2OutlinedMesh = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    outlineThickness = 0.0018,
  ) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.layers.set(2);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    parent.add(mesh);
    disposableGeos.push(geo);
    disposableMats.push(mat);
    registerForegroundMaskMesh(mesh, false, [mat]);

    const outlineMesh = new THREE.Mesh(geo, getSharedPhoneOutlineMat(outlineThickness));
    outlineMesh.layers.set(2);
    outlineMesh.castShadow = false;
    outlineMesh.receiveShadow = false;
    parent.add(outlineMesh);
    registerNormalHiddenObj(outlineMesh);
    return mesh;
  };

  // Build Raiden Shogun Smol's iconic flowing right kimono furisode sleeve + dark-indigo wrist guard
  // aligned along the exact forearm axis of mita_hand_phone.glb using the 2048x1024 HD upscaled original sleeve texture
  const texLoader = new THREE.TextureLoader(loadingManager);
  const raidenKimonoTex = texLoader.load('/assets/raiden_sleeve_hd.webp?v=6');
  raidenKimonoTex.colorSpace = THREE.SRGBColorSpace;
  raidenKimonoTex.wrapS = THREE.ClampToEdgeWrapping;
  raidenKimonoTex.wrapT = THREE.ClampToEdgeWrapping;
  raidenKimonoTex.minFilter = THREE.LinearMipmapLinearFilter;
  raidenKimonoTex.magFilter = THREE.LinearFilter;
  raidenKimonoTex.anisotropy = Math.min(maxAniso, 16);
  disposableTexs.push(raidenKimonoTex);

  const buildRaidenRightSleeveGroup = (): THREE.Group => {
    const sleeveGroup = new THREE.Group();
    sleeveGroup.name = 'RaidenKimonoSleeveFPS';
    sleeveGroup.layers.set(2);

    // Forearm centerline curve from wrist emergence toward right shoulder/bottom-right camera edge
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.056, -0.045, -0.004), // t = 0: wrist cuff base
      new THREE.Vector3(0.088, -0.088, 0.042),  // t = 0.25: lower forearm
      new THREE.Vector3(0.185, -0.172, 0.155),  // t = 0.60: mid forearm
      new THREE.Vector3(0.365, -0.295, 0.325),  // t = 1.0: upper arm offscreen
    ]);

    // Build orthonormal frame (tangent T, up-ish U, side S) at parameter t along armCurve
    const worldUp = new THREE.Vector3(0, 1, 0);
    const getArmFrame = (t: number) => {
      const p = armCurve.getPoint(t);
      const T = armCurve.getTangent(t).normalize();
      const S = new THREE.Vector3().crossVectors(worldUp, T).normalize();
      const U = new THREE.Vector3().crossVectors(T, S).normalize();
      return { p, T, U, S };
    };

    // 1. Sleek fitted dark-indigo fingerless wrist guard with delicate gold trim (matches Raiden's right wrist)
    const buildFittedTube = (
      t0: number,
      t1: number,
      rx0: number,
      ry0: number,
      rx1: number,
      ry1: number,
      segsLen = 6,
      segsRad = 20,
    ) => {
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      for (let i = 0; i <= segsLen; i++) {
        const u = i / segsLen;
        const t = t0 + (t1 - t0) * u;
        const { p, U, S } = getArmFrame(t);
        const rx = rx0 + (rx1 - rx0) * u;
        const ry = ry0 + (ry1 - ry0) * u;
        for (let j = 0; j <= segsRad; j++) {
          const v = j / segsRad;
          const a = v * Math.PI * 2;
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          const vx = p.x + S.x * ca * rx + U.x * sa * ry;
          const vy = p.y + S.y * ca * rx + U.y * sa * ry;
          const vz = p.z + S.z * ca * rx + U.z * sa * ry;
          positions.push(vx, vy, vz);
          uvs.push(u, v);
        }
      }
      const stride = segsRad + 1;
      for (let i = 0; i < segsLen; i++) {
        for (let j = 0; j < segsRad; j++) {
          const a = i * stride + j;
          const b = a + stride;
          const c = b + 1;
          const d = a + 1;
          indices.push(a, b, d, b, c, d);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return geo;
    };

    const wristGuardMat = new THREE.MeshBasicMaterial({
      color: linearHex(0x2d2244),
      side: THREE.DoubleSide,
    });
    const goldTrimMat = new THREE.MeshBasicMaterial({
      color: linearHex(0xdcc288),
      side: THREE.DoubleSide,
    });
    const innerCuffMat = new THREE.MeshBasicMaterial({
      color: linearHex(0xf2ecfa),
      side: THREE.DoubleSide,
    });
    const innerLiningMat = new THREE.MeshBasicMaterial({
      color: linearHex(0x3a2859),
      side: THREE.DoubleSide,
    });

    // Dark-indigo wrist cuff hugging the forearm right behind the hand
    const wristGuardGeo = buildFittedTube(0.0, 0.14, 0.029, 0.025, 0.032, 0.028, 5, 20);
    addLayer2OutlinedMesh(sleeveGroup, wristGuardGeo, wristGuardMat, 0.0012);

    // Fine gold cuff trim ring at the hand-side border of the dark-indigo wrist guard
    const goldBandGeo = buildFittedTube(0.0, 0.022, 0.0302, 0.0262, 0.0305, 0.0265, 2, 20);
    addLayer2OutlinedMesh(sleeveGroup, goldBandGeo, goldTrimMat, 0.0009);

    // Pale-lilac white inner kimono under-sleeve (juban) peeking out of the wide outer furisode opening
    const jubanGeo = buildFittedTube(0.075, 0.24, 0.043, 0.042, 0.049, 0.048, 6, 22);
    addLayer2OutlinedMesh(sleeveGroup, jubanGeo, innerCuffMat, 0.0014);

    // 2. Flowing wide Raiden Shogun furisode kimono outer sleeve (textured directly from raiden_kimono_tex.jpg)
    // Cross-section flares smoothly downward beneath the arm (-U direction) like an authentic furisode kimono sleeve
    const buildFurisodeSleeveGeo = (
      tStart: number,
      tEnd: number,
      scaleOffset: number,
      invertWinding: boolean,
    ) => {
      const segsLen = 18;
      const segsRad = 28;
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];

      for (let i = 0; i <= segsLen; i++) {
        const uLen = i / segsLen; // 0 = wrist opening cuff, 1 = shoulder/camera exit
        const t = tStart + (tEnd - tStart) * uLen;
        const { p, U, S } = getArmFrame(t);

        // Furisode silhouette: fitted rounded top over forearm, wide graceful hanging drape underneath (-U)
        const drapeFlare = Math.sin(Math.min(1, uLen * 1.15) * Math.PI * 0.65);
        const sideW = 0.052 + 0.024 * uLen + scaleOffset;
        const topH = 0.046 + 0.018 * uLen + scaleOffset;
        const bottomDrop = 0.092 + 0.072 * drapeFlare + scaleOffset;

        for (let j = 0; j <= segsRad; j++) {
          const vRad = j / segsRad; // 0..1 around sleeve perimeter
          const a = vRad * Math.PI * 2;
          const ca = Math.cos(a);
          const sa = Math.sin(a);

          // Asymmetric vertical profile: rounded top (sa > 0), deep graceful kimono drop bottom (sa < 0)
          const rY = sa >= 0 ? topH : bottomDrop;
          // Slight gentle tapering toward the bottom fold of the hanging sleeve for crisp kimono crease look
          const foldPinch = sa < 0 ? 1.0 - 0.32 * Math.pow(-sa, 1.5) : 1.0;
          const rX = sideW * foldPinch;

          // Subtle fabric ripple along the hanging lower sleeve edge
          const ripple = sa < -0.2 ? Math.sin(uLen * 9.0 + a * 2.0) * 0.0025 * (-sa) : 0;

          const vx = p.x + S.x * (ca * rX + ripple) + U.x * (sa * rY);
          const vy = p.y + S.y * (ca * rX + ripple) + U.y * (sa * rY);
          const vz = p.z + S.z * (ca * rX + ripple) + U.z * (sa * rY);
          positions.push(vx, vy, vz);

          // Exact original right-sleeve UV layout mapped 1:1 onto the 2048x1024 HD upscaled sleeve texture
          const wrapSym = Math.abs(((vRad + 0.25) % 1.0) * 2.0 - 1.0); // 0 at outer visible side, 1 at inner side
          const uTex = 1.0 - wrapSym;
          const vTex = uLen;
          uvs.push(uTex, vTex);
        }
      }

      const stride = segsRad + 1;
      for (let i = 0; i < segsLen; i++) {
        for (let j = 0; j < segsRad; j++) {
          const a = i * stride + j;
          const b = a + stride;
          const c = b + 1;
          const d = a + 1;
          if (invertWinding) {
            indices.push(a, d, b, b, d, c);
          } else {
            indices.push(a, b, d, b, c, d);
          }
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return geo;
    };

    const kimonoOuterMat = new THREE.MeshBasicMaterial({
      map: raidenKimonoTex,
      color: linearHex(0xf9f3fc),
      side: THREE.DoubleSide,
    });
    const outerSleeveGeo = buildFurisodeSleeveGeo(0.11, 1.0, 0.0, false);
    addLayer2OutlinedMesh(sleeveGroup, outerSleeveGeo, kimonoOuterMat, 0.0018);

    // Dark-violet inner sleeve lining so looking into the wide kimono cuff opening shows crisp cloth depth
    const innerSleeveGeo = buildFurisodeSleeveGeo(0.115, 0.72, -0.0045, true);
    const innerSleeveMesh = new THREE.Mesh(innerSleeveGeo, innerLiningMat);
    innerSleeveMesh.layers.set(2);
    sleeveGroup.add(innerSleeveMesh);
    disposableGeos.push(innerSleeveGeo);
    disposableMats.push(innerLiningMat);
    registerForegroundMaskMesh(innerSleeveMesh, false, [innerLiningMat]);

    // 3. Purple braided kimono cord tie & bow accent along the visible outer side of the sleeve cuff
    const cordMat = new THREE.MeshBasicMaterial({ color: linearHex(0x5c3e96) });
    const fCord = getArmFrame(0.22);
    const knotPos = fCord.p
      .clone()
      .addScaledVector(fCord.S, -0.056)
      .addScaledVector(fCord.U, -0.018);
    const knotGeo = new THREE.SphereGeometry(0.0075, 10, 8);
    knotGeo.translate(knotPos.x, knotPos.y, knotPos.z);
    addLayer2OutlinedMesh(sleeveGroup, knotGeo, cordMat, 0.001);

    for (const dir of [-1, 1]) {
      const loopGeo = new THREE.TorusGeometry(0.0095, 0.0028, 6, 14);
      loopGeo.rotateY(Math.PI * 0.35 * dir);
      loopGeo.translate(
        knotPos.x + fCord.T.x * 0.008 * dir - fCord.U.x * 0.005,
        knotPos.y + fCord.T.y * 0.008 * dir - fCord.U.y * 0.005,
        knotPos.z + fCord.T.z * 0.008 * dir - fCord.U.z * 0.005,
      );
      addLayer2OutlinedMesh(sleeveGroup, loopGeo, cordMat, 0.0009);
    }

    return sleeveGroup;
  };

  // Load rigged hand + smartphone GLB on Layer 2 (visible to main camera, hidden from planar mirror vCam)
  const gltfLoader = createGltfLoader(loadingManager);
  gltfLoader.load(
    '/assets/mita_hand_phone.glb',
    (hgltf) => {
      if (disposed) return;
      const hRoot = hgltf.scene;
      const loadedMeshes: THREE.Mesh[] = [];
      hRoot.traverse((obj) => {
        obj.layers.set(2);
        if ((obj as THREE.Mesh).isMesh) {
          loadedMeshes.push(obj as THREE.Mesh);
        }
      });

      loadedMeshes.forEach((mesh) => {
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        mesh.layers.set(2);

        // Hide Mita's ribbed sweater sleeve — replaced below with Raiden Shogun Smol's matching kimono sleeve
        if (mesh.name.toLowerCase().includes('sweater')) {
          mesh.visible = false;
          return;
        }

        const origMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const newMats = origMats.map((mat) => {
          if (!mat) return mat;
          const stdMat = mat as THREE.MeshStandardMaterial;
          if (stdMat.map) {
            stdMat.map.colorSpace = THREE.SRGBColorSpace;
            stdMat.map.anisotropy = Math.min(maxAniso, 16);
          }
          if (stdMat.name === 'PhoneFrame' || stdMat.name === 'PhoneScreenBg') {
            return new THREE.MeshBasicMaterial({
              color: stdMat.name === 'PhoneFrame' ? new THREE.Color(0x1e1429) : new THREE.Color(0x120b1a),
            });
          }
          // Match Raiden Shogun Smol's pale warm porcelain anime skin tone
          return new THREE.MeshBasicMaterial({
            map: stdMat.map || null,
            color: linearHex(0xfff5f1),
          });
        });
        const isArr = Array.isArray(mesh.material);
        mesh.material = isArr ? newMats : newMats[0];
        registerForegroundMaskMesh(mesh, isArr, newMats);
        disposableGeos.push(mesh.geometry);
        origMats.forEach((m) => m?.dispose());
        newMats.forEach((m) => {
          if (m) disposableMats.push(m);
        });
        for (const m of origMats) {
          const map = (m as THREE.MeshStandardMaterial | undefined)?.map;
          if (map) disposableTexs.push(map);
        }

        // Subtle 3D BackSide inverted-hull anime outline (#3b1829) matching Raiden's body in the mirror
        const outlineMesh = new THREE.Mesh(mesh.geometry, getSharedPhoneOutlineMat(0.0018));
        outlineMesh.layers.set(2);
        outlineMesh.castShadow = false;
        outlineMesh.receiveShadow = false;
        outlineMesh.position.copy(mesh.position);
        outlineMesh.quaternion.copy(mesh.quaternion);
        outlineMesh.scale.copy(mesh.scale);
        if (mesh.parent) mesh.parent.add(outlineMesh);
        registerNormalHiddenObj(outlineMesh);
      });

      hRoot.add(buildRaidenRightSleeveGroup());
      phoneRigGroup.add(hRoot);
      onAssetReady?.(phoneRigGroup);
    },
    undefined,
    (err) => {
      console.error('Hand+Phone GLB load error:', err);
    },
  );

  const raycaster = new THREE.Raycaster();
  raycaster.layers.set(2);
  const pointer = new THREE.Vector2();

  function updatePointerFromClient(clientX: number, clientY: number) {
    if (getViewportSize) {
      const vp = getViewportSize();
      const w = vp.width || 1;
      const h = vp.height || 1;
      pointer.x = (clientX / w) * 2 - 1;
      pointer.y = -(clientY / h) * 2 + 1;
    } else {
      const rect = domElement.getBoundingClientRect();
      const w = rect.width || domElement.clientWidth || window.innerWidth || 1;
      const h = rect.height || domElement.clientHeight || window.innerHeight || 1;
      pointer.x = ((clientX - rect.left) / w) * 2 - 1;
      pointer.y = -((clientY - rect.top) / h) * 2 + 1;
    }
    raycaster.setFromCamera(pointer, camera);
  }

  function hitPhoneScreen(clientX: number, clientY: number): number {
    if (!phoneRigGroup.visible || phoneProgress < 0.7) return -1;
    updatePointerFromClient(clientX, clientY);
    const hits = raycaster.intersectObject(phoneScreenMesh, false);
    if (hits.length === 0 || !hits[0].uv) return -1;
    const px = hits[0].uv.x * LOGICAL_W;
    const py = (1.0 - hits[0].uv.y) * LOGICAL_H;
    if (px >= 26 && px <= 486) {
      // Row 0: Phone Number
      if (py >= 166 && py <= 270) return 0;
      // Row 1: Email Address
      if (py >= 286 && py <= 390) return 1;
      // Rows 3..6: Social links hairline list (GitHub, LinkedIn, Facebook, Discord)
      if (py >= 414 && py < 414 + SOCIAL_CONTACTS.length * 66) {
        const sIdx = Math.floor((py - 414) / 66);
        if (sIdx >= 0 && sIdx < SOCIAL_CONTACTS.length) return 3 + sIdx;
      }
      // Primary CTA: Send a Letter
      if (py >= 716 && py <= 820) return 2;
      // Quiet Footer Link: Resume PDF
      if (py >= 842 && py <= 892) return 7;
    }
    return -1;
  }

  let lastPhoneClockSec = -1;

  return {
    group: phoneRigGroup,
    setOpen(isOpen: boolean) {
      phoneTarget = isOpen ? 1.0 : 0.0;
      if (!isOpen && phoneHoverIdx !== -1) {
        phoneHoverIdx = -1;
        needsRedrawOnOpen = true;
      } else if (isOpen && needsRedrawOnOpen) {
        needsRedrawOnOpen = false;
        drawPhoneScreen(performance.now() * 0.001);
      }
    },
    isOpen() {
      return phoneTarget > 0.5;
    },
    getProgress() {
      return phoneProgress;
    },
    showToast(message: string) {
      const nowSec = performance.now() * 0.001;
      phoneToast = message;
      phoneToastUntil = nowSec + 2.8;
      drawPhoneScreen(nowSec);
    },
    update(nowSec: number, dt: number) {
      if (phoneTarget === 0 && phoneProgress === 0 && !phoneRigGroup.visible) {
        const baseCameraFov = getBaseFov ? getBaseFov() : initialCameraFov;
        if (Math.abs(camera.fov - baseCameraFov) > 1e-4) {
          camera.fov = baseCameraFov;
          camera.updateProjectionMatrix();
        }
        return;
      }
      const step = Math.min(dt || 0.016, 0.05) * 2.4;
      if (Math.abs(phoneProgress - phoneTarget) > 0.001) {
        phoneProgress +=
          Math.sign(phoneTarget - phoneProgress) *
          Math.min(Math.abs(phoneTarget - phoneProgress), step);
      } else {
        phoneProgress = phoneTarget;
      }
      if (phoneTarget === 0 && phoneProgress <= 0.005) {
        phoneProgress = 0;
      }
      const k = phoneProgress;
      const e = 1.0 - Math.pow(1.0 - k, 3.0);

      // Smoothly zoom camera FOV in as the phone rises into view
      const vp = getViewportSize
        ? getViewportSize()
        : { width: window.innerWidth, height: window.innerHeight };
      const baseCameraFov = getBaseFov ? getBaseFov() : initialCameraFov;
      const phoneFraming = computePhoneMobileFraming(vp.width, vp.height);
      const targetFov = baseCameraFov + (phoneFraming.zoomedFov - baseCameraFov) * e;
      if (Math.abs(camera.fov - targetFov) > 0.005) {
        camera.fov = targetFov;
        camera.updateProjectionMatrix();
      } else if (phoneTarget === 0 && phoneProgress === 0 && camera.fov !== baseCameraFov) {
        camera.fov = baseCameraFov;
        camera.updateProjectionMatrix();
      }

      const vis = phoneProgress > 0.005;
      phoneRigGroup.visible = vis;
      if (!vis) return;

      const swayX = Math.sin(nowSec * 1.4) * 0.0009 * e;
      const swayY = Math.cos(nowSec * 1.9) * 0.0007 * e;
      const swayR = Math.sin(nowSec * 1.1) * 0.004 * e;

      phoneRigGroup.position.set(
        0.042 * (1.0 - e) + swayX,
        -0.29 * (1.0 - e) + (-0.001 + phoneFraming.yOffset) * e + swayY,
        -0.29 * (1.0 - e) + (-0.198 + phoneFraming.zOffset) * e,
      );
      phoneRigGroup.rotation.set(
        -0.50 * (1.0 - e) + 0.008 * e,
        -0.18 * (1.0 - e) - 0.01 * e + swayR,
        -0.10 * (1.0 - e) + 0.015 * e,
      );

      const toastVisible = Boolean(phoneToast && nowSec < phoneToastUntil);
      const wholeSec = Math.floor(nowSec);
      if (toastVisible !== lastPhoneToastVisible) {
        drawPhoneScreen(nowSec);
      } else if (wholeSec !== lastPhoneClockSec) {
        lastPhoneClockSec = wholeSec;
        const now = new Date();
        const minuteKey = `${now.getHours() % 12 || 12}:${String(now.getMinutes()).padStart(2, '0')}`;
        if (minuteKey !== lastPhoneMinuteKey) {
          drawPhoneScreen(nowSec);
        }
      }
    },
    handlePointerUp(clientX: number, clientY: number): boolean {
      const idx = hitPhoneScreen(clientX, clientY);
      const nowSec = performance.now() * 0.001;
      if (idx === 0) {
        copyTextSafely(CONTACT_INFO.phoneDisplay);
        phoneToast = `Copied ${CONTACT_INFO.phoneDisplay}`;
        phoneToastUntil = nowSec + 2.6;
        drawPhoneScreen(nowSec);
        return true;
      }
      if (idx === 1) {
        copyTextSafely(CONTACT_INFO.email);
        phoneToast = `Copied ${CONTACT_INFO.email}`;
        phoneToastUntil = nowSec + 2.6;
        drawPhoneScreen(nowSec);
        return true;
      }
      if (idx === 2) {
        onOpenLetterPrompt?.();
        return true;
      }
      if (idx >= 3 && idx <= 6) {
        const social = SOCIAL_CONTACTS[idx - 3];
        if (social) {
          if (social.actionType === 'copy' && social.copyValue) {
            copyTextSafely(social.copyValue);
            phoneToast = `Copied Discord: ${social.copyValue}`;
          } else if (social.url) {
            triggerAnchorNavigation(social.url, { newTab: true });
            phoneToast = `Opening ${social.label}...`;
          }
          phoneToastUntil = nowSec + 2.6;
          drawPhoneScreen(nowSec);
          return true;
        }
      }
      if (idx === 7) {
        triggerAnchorNavigation(CONTACT_INFO.resumeUrl, { newTab: true });
        phoneToast = 'Opening Resume PDF...';
        phoneToastUntil = nowSec + 2.6;
        drawPhoneScreen(nowSec);
        return true;
      }
      return false;
    },
    handlePointerMove(clientX: number, clientY: number): boolean {
      if (!phoneRigGroup.visible || phoneProgress < 0.7) return false;
      const idx = hitPhoneScreen(clientX, clientY);
      if (idx !== phoneHoverIdx) {
        phoneHoverIdx = idx;
        drawPhoneScreen(performance.now() * 0.001);
      }
      return idx >= 0;
    },
    hitBody(clientX: number, clientY: number): boolean {
      if (!phoneRigGroup.visible || phoneProgress < 0.35) return false;
      updatePointerFromClient(clientX, clientY);
      return raycaster.intersectObject(phoneRigGroup, true).length > 0;
    },
    dispose() {
      disposed = true;
      if (meshEntries) {
        for (let i = 0; i < addedNormalEntries.length; i++) {
          const idx = meshEntries.indexOf(addedNormalEntries[i]);
          if (idx >= 0) meshEntries.splice(idx, 1);
        }
      }
      addedNormalEntries.length = 0;
      if (normalPassHidden) {
        for (let i = 0; i < addedNormalHidden.length; i++) {
          const idx = normalPassHidden.indexOf(addedNormalHidden[i]);
          if (idx >= 0) normalPassHidden.splice(idx, 1);
        }
      }
      addedNormalHidden.length = 0;
      phoneScreenGeo.dispose();
      phoneScreenMat.dispose();
      phoneTex.dispose();
      raidenKimonoTex.dispose();
      for (const g of disposableGeos) g.dispose();
      for (const m of disposableMats) m.dispose();
      for (const t of disposableTexs) t.dispose();
      const resetFov = getBaseFov ? getBaseFov() : initialCameraFov;
      if (camera.fov !== resetFov) {
        camera.fov = resetFov;
        camera.updateProjectionMatrix();
      }
      camera.remove(phoneRigGroup);
    },
  };
}
