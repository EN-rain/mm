import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { linearHex } from './colorUtils';
import { computePhoneMobileFraming } from './mobileCamera';

export interface PhoneRigController {
  setOpen: (isOpen: boolean) => void;
  isOpen: () => boolean;
  getProgress: () => number;
  update: (nowSec: number, dt: number) => void;
  handlePointerUp: (clientX: number, clientY: number) => boolean;
  handlePointerMove: (clientX: number, clientY: number) => boolean;
  dispose: () => void;
}

interface PhoneRigOptions {
  camera: THREE.PerspectiveCamera;
  domElement: HTMLCanvasElement;
  maxAniso: number;
  onDismiss: () => void;
  getBaseFov?: () => number;
  getViewportSize?: () => { width: number; height: number };
}

function copyTextSafely(text: string) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      void navigator.clipboard.writeText(text);
    }
  } catch {
    // Ignore clipboard restrictions inside sandboxed iframes
  }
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
  const { camera, domElement, maxAniso, onDismiss, getBaseFov, getViewportSize } = opts;

  const phoneRigGroup = new THREE.Group();
  phoneRigGroup.visible = false;
  camera.add(phoneRigGroup);

  const phoneCanvas = document.createElement('canvas');
  phoneCanvas.width = 512;
  phoneCanvas.height = 1024;
  const pctx = phoneCanvas.getContext('2d')!;
  const phoneTex = new THREE.CanvasTexture(phoneCanvas);
  phoneTex.colorSpace = THREE.SRGBColorSpace;
  phoneTex.anisotropy = Math.min(maxAniso, 8);

  let phoneHoverIdx = -1;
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

  function drawPhoneScreen(nowSec: number) {
    const W = 512;
    const H = 1024;

    // Warm cream architectural canvas harmonizing with the 3D bedroom & HUD palette
    pctx.fillStyle = '#fbf6f1';
    pctx.fillRect(0, 0, W, H);

    // 1. Top Status Bar & Minimal Dynamic Island Cutout
    pRoundRect(pctx, W * 0.5 - 52, 20, 104, 24, 12);
    pctx.fillStyle = '#1b1121';
    pctx.fill();

    const d = new Date();
    const hh = d.getHours() % 12 || 12;
    const mm = String(d.getMinutes()).padStart(2, '0');
    pctx.textAlign = 'left';
    pctx.fillStyle = '#361f33';
    pctx.font = '700 22px "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.fillText(`${hh}:${mm}`, 34, 40);

    // Signal bars
    for (let b = 0; b < 4; b++) {
      const bh = 7 + b * 3.3;
      pctx.fillStyle = b < 3 ? '#361f33' : 'rgba(54, 31, 51, 0.22)';
      pctx.fillRect(W - 114 + b * 7, 39 - bh, 4.5, bh);
    }

    // Battery outline
    pctx.strokeStyle = '#361f33';
    pctx.lineWidth = 2;
    pRoundRect(pctx, W - 76, 22, 40, 19, 5);
    pctx.stroke();
    pctx.fillStyle = '#361f33';
    pRoundRect(pctx, W - 72, 26, 29, 11, 2.5);
    pctx.fill();
    pctx.fillRect(W - 34, 28, 3, 7);

    // 2. Clean Editorial Typographic Header (zero photo, zero avatar circle)
    pctx.fillStyle = '#a06f85';
    pctx.font = '700 14px "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.fillText('CONTACTS  ·  EDRIAN C. NIEVES', 32, 104);

    pctx.fillStyle = '#321c30';
    pctx.font = '700 48px Georgia, "Times New Roman", serif';
    pctx.fillText("Let's build", 32, 166);
    pctx.fillText('something.', 32, 220);

    pctx.fillStyle = '#7b5b70';
    pctx.font = '500 18px "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.fillText('Full-Stack, Game & Interactive 3D Developer', 32, 260);

    // Crisp hairline rule
    pctx.fillStyle = 'rgba(90, 52, 84, 0.14)';
    pctx.fillRect(32, 288, W - 64, 1.5);

    // 3. Bento Card 1 (Full-width Hero GitHub Card — Deep Plum)
    const ghX = 32;
    const ghY = 314;
    const ghW = W - 64;
    const ghH = 144;
    const isGhHov = phoneHoverIdx === 0;
    pRoundRect(pctx, ghX, ghY, ghW, ghH, 24);
    pctx.fillStyle = isGhHov ? '#5c3357' : '#4a2946';
    pctx.fill();

    // Subtle top-right geometric accent arc inside hero card
    pctx.save();
    pRoundRect(pctx, ghX, ghY, ghW, ghH, 24);
    pctx.clip();
    pctx.strokeStyle = 'rgba(244, 184, 200, 0.14)';
    pctx.lineWidth = 2;
    pctx.beginPath();
    pctx.arc(ghX + ghW - 24, ghY + 18, 78, 0, Math.PI * 2);
    pctx.stroke();
    pctx.beginPath();
    pctx.arc(ghX + ghW - 24, ghY + 18, 46, 0, Math.PI * 2);
    pctx.stroke();
    pctx.restore();

    // Code brackets icon + "TAP TO COPY" cue
    pctx.strokeStyle = '#f4b8c8';
    pctx.lineWidth = 2.4;
    pctx.lineCap = 'round';
    pctx.lineJoin = 'round';
    const icx = ghX + 42;
    const icy = ghY + 42;
    pctx.beginPath();
    pctx.moveTo(icx - 6, icy - 8);
    pctx.lineTo(icx - 14, icy);
    pctx.lineTo(icx - 6, icy + 8);
    pctx.moveTo(icx + 6, icy - 8);
    pctx.lineTo(icx + 14, icy);
    pctx.lineTo(icx + 6, icy + 8);
    pctx.moveTo(icx + 2, icy - 9);
    pctx.lineTo(icx - 2, icy + 9);
    pctx.stroke();

    pctx.fillStyle = 'rgba(255, 244, 240, 0.62)';
    pctx.font = '700 12px "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.textAlign = 'right';
    pctx.fillText('TAP TO COPY', ghX + ghW - 26, ghY + 46);
    pctx.textAlign = 'left';

    pctx.fillStyle = '#fff8f4';
    pctx.font = '700 26px "Manrope", "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.fillText('github.com/EN-rain', ghX + 26, ghY + 96);

    pctx.fillStyle = '#e5cad6';
    pctx.font = '500 15.5px "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.fillText('Open-source code, games & plugins', ghX + 26, ghY + 123);

    // 4. Bento Middle Row — 2 Square Cards side by side (Say Hello + Featured Stack)
    const tileY = 476;
    const tileH = 166;
    const tileGap = 16;
    const tileW = (W - 64 - tileGap) * 0.5;

    // Left Tile: Send Hello (warm blush surface)
    const t0X = 32;
    const isT0Hov = phoneHoverIdx === 1;
    pRoundRect(pctx, t0X, tileY, tileW, tileH, 24);
    pctx.fillStyle = isT0Hov ? '#f0ced9' : '#f6dfe7';
    pctx.fill();
    pctx.strokeStyle = 'rgba(90, 52, 84, 0.12)';
    pctx.lineWidth = 1.2;
    pctx.stroke();

    // Paper plane icon in plum badge
    pRoundRect(pctx, t0X + 22, tileY + 22, 44, 44, 14);
    pctx.fillStyle = '#fff8f4';
    pctx.fill();
    pctx.strokeStyle = '#5a3454';
    pctx.lineWidth = 2.2;
    pctx.lineCap = 'round';
    pctx.lineJoin = 'round';
    pctx.beginPath();
    pctx.moveTo(t0X + 34, tileY + 44);
    pctx.lineTo(t0X + 54, tileY + 35);
    pctx.lineTo(t0X + 46, tileY + 54);
    pctx.lineTo(t0X + 42, tileY + 46);
    pctx.closePath();
    pctx.stroke();

    pctx.fillStyle = '#321c30';
    pctx.font = '700 22px "Manrope", "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.fillText('Say Hello', t0X + 22, tileY + 114);

    pctx.fillStyle = '#7a526c';
    pctx.font = '500 15px "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.fillText('Send a quick ping', t0X + 22, tileY + 140);

    // Right Tile: Portfolio / Works (crisp white surface)
    const t1X = t0X + tileW + tileGap;
    const isT1Hov = phoneHoverIdx === 2;
    pRoundRect(pctx, t1X, tileY, tileW, tileH, 24);
    pctx.fillStyle = isT1Hov ? '#f5ece5' : '#ffffff';
    pctx.fill();
    pctx.strokeStyle = 'rgba(90, 52, 84, 0.12)';
    pctx.lineWidth = 1.2;
    pctx.stroke();

    // Stacked layers icon in blush badge
    pRoundRect(pctx, t1X + 22, tileY + 22, 44, 44, 14);
    pctx.fillStyle = '#faedf1';
    pctx.fill();
    pctx.strokeStyle = '#c85b77';
    pctx.lineWidth = 2.1;
    pctx.beginPath();
    pctx.moveTo(t1X + 44, tileY + 34);
    pctx.lineTo(t1X + 55, tileY + 40);
    pctx.lineTo(t1X + 44, tileY + 46);
    pctx.lineTo(t1X + 33, tileY + 40);
    pctx.closePath();
    pctx.stroke();
    pctx.beginPath();
    pctx.moveTo(t1X + 33, tileY + 46);
    pctx.lineTo(t1X + 44, tileY + 52);
    pctx.lineTo(t1X + 55, tileY + 46);
    pctx.stroke();

    pctx.fillStyle = '#321c30';
    pctx.font = '700 22px "Manrope", "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.fillText('6 Projects', t1X + 22, tileY + 114);

    pctx.fillStyle = '#7a5b70';
    pctx.font = '500 15px "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.fillText('CHEMQuest · Tsuki', t1X + 22, tileY + 140);

    // 5. Bento Bottom Wide Card — Two-Column Details (Education | Location)
    const infoX = 32;
    const infoY = 660;
    const infoW = W - 64;
    const infoH = 128;
    const isInfoHov = phoneHoverIdx === 3;
    pRoundRect(pctx, infoX, infoY, infoW, infoH, 24);
    pctx.fillStyle = isInfoHov ? '#f5ece5' : '#ffffff';
    pctx.fill();
    pctx.strokeStyle = 'rgba(90, 52, 84, 0.12)';
    pctx.lineWidth = 1.2;
    pctx.stroke();

    // Vertical hairline divider
    pctx.fillStyle = 'rgba(90, 52, 84, 0.12)';
    pctx.fillRect(infoX + infoW * 0.5, infoY + 24, 1.2, infoH - 48);

    // Left column: Education
    pctx.fillStyle = '#a06f85';
    pctx.font = '700 12px "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.fillText('EDUCATION', infoX + 24, infoY + 38);

    pctx.fillStyle = '#321c30';
    pctx.font = '700 21px "Manrope", "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.fillText('BSIT · WIT', infoX + 24, infoY + 72);

    pctx.fillStyle = '#7a5b70';
    pctx.font = '500 14.5px "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.fillText('Class of 2026', infoX + 24, infoY + 100);

    // Right column: Location
    const col2X = infoX + infoW * 0.5 + 24;
    pctx.fillStyle = '#a06f85';
    pctx.font = '700 12px "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.fillText('LOCATION', col2X, infoY + 38);

    pctx.fillStyle = '#321c30';
    pctx.font = '700 21px "Manrope", "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.fillText('Iloilo, PH', col2X, infoY + 72);

    pctx.fillStyle = '#7a5b70';
    pctx.font = '500 14.5px "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.fillText('GMT +8 · Available', col2X, infoY + 100);

    // 6. Floating Feedback Toast (when tapped)
    if (phoneToast && nowSec < phoneToastUntil) {
      pRoundRect(pctx, 52, 816, W - 104, 52, 26);
      pctx.fillStyle = '#361f33';
      pctx.fill();
      pctx.fillStyle = '#fff8f4';
      pctx.font = '600 17px "DM Sans", "Segoe UI", system-ui, sans-serif';
      pctx.textAlign = 'center';
      pctx.fillText(phoneToast, W * 0.5, 848);
      pctx.textAlign = 'left';
    }

    // 7. Clean Interactive "Put Away" Button + Minimal Home Indicator
    const closeBtnW = 224;
    const closeBtnH = 50;
    const closeBtnX = (W - closeBtnW) * 0.5;
    const closeBtnY = 900;
    const isCloseHov = phoneHoverIdx === 99;
    pRoundRect(pctx, closeBtnX, closeBtnY, closeBtnW, closeBtnH, 25);
    pctx.fillStyle = isCloseHov ? '#efe2db' : '#f4eae3';
    pctx.fill();
    pctx.strokeStyle = isCloseHov ? 'rgba(90, 52, 84, 0.34)' : 'rgba(90, 52, 84, 0.16)';
    pctx.lineWidth = 1.2;
    pctx.stroke();

    pctx.fillStyle = '#4a2946';
    pctx.font = '600 17px "DM Sans", "Segoe UI", system-ui, sans-serif';
    pctx.textAlign = 'center';
    pctx.fillText('Put Phone Away', W * 0.5, closeBtnY + 31);
    pctx.textAlign = 'left';

    // Minimal Home Bar
    pRoundRect(pctx, W * 0.5 - 82, H - 30, 164, 6.5, 3.25);
    pctx.fillStyle = isCloseHov ? '#5a3454' : 'rgba(54, 31, 51, 0.24)';
    pctx.fill();

    lastPhoneMinuteKey = `${hh}:${mm}`;
    lastPhoneToastVisible = Boolean(phoneToast && nowSec < phoneToastUntil);
    phoneTex.needsUpdate = true;
  }

  drawPhoneScreen(0);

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
        vec4 texel = texture2D(uMap, vUv);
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

    const outlineMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x3b1829),
      side: THREE.BackSide,
    });
    outlineMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        transformed += normalize(normal) * ${outlineThickness.toFixed(4)};`,
      );
    };
    const outlineMesh = new THREE.Mesh(geo, outlineMat);
    outlineMesh.layers.set(2);
    outlineMesh.castShadow = false;
    outlineMesh.receiveShadow = false;
    parent.add(outlineMesh);
    disposableMats.push(outlineMat);
    return mesh;
  };

  // Build Raiden Shogun Smol's iconic flowing right kimono furisode sleeve + dark-indigo wrist guard
  // aligned along the exact forearm axis of mita_hand_phone.glb so the Contacts arm matches her outfit 1:1
  const texLoader = new THREE.TextureLoader();
  const raidenKimonoTex = texLoader.load('/assets/raiden_kimono_tex.jpg');
  raidenKimonoTex.colorSpace = THREE.SRGBColorSpace;
  raidenKimonoTex.anisotropy = Math.min(maxAniso, 8);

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

          // Map directly onto Raiden's exact right-sleeve panel in public/assets/raiden_kimono_tex.jpg:
          // vTex = 0.696 is the white scalloped cuff border (at uLen = 0);
          // vTex = 0.855 is the pale-lilac upper shoulder brocade (at uLen = 1);
          // uTex sweeps across the lilac-to-violet gradient & gold Electro mitsudomoe swirl (0.015..0.425)!
          const wrapSym = Math.abs(((vRad + 0.25) % 1.0) * 2.0 - 1.0); // 0 at outer visible side, 1 at inner side
          const uTex = 0.422 - wrapSym * 0.395;
          const vTex = 0.697 + uLen * 0.156;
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
  const gltfLoader = new GLTFLoader();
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
            stdMat.map.anisotropy = Math.min(maxAniso, 8);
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
        mesh.material = Array.isArray(mesh.material) ? newMats : newMats[0];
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
        const outlineMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(0x3b1829),
          side: THREE.BackSide,
        });
        outlineMat.onBeforeCompile = (shader) => {
          shader.vertexShader = shader.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            transformed += normalize(normal) * 0.0018;`,
          );
        };
        const outlineMesh = new THREE.Mesh(mesh.geometry, outlineMat);
        outlineMesh.layers.set(2);
        outlineMesh.castShadow = false;
        outlineMesh.receiveShadow = false;
        outlineMesh.position.copy(mesh.position);
        outlineMesh.quaternion.copy(mesh.quaternion);
        outlineMesh.scale.copy(mesh.scale);
        if (mesh.parent) mesh.parent.add(outlineMesh);
        disposableMats.push(outlineMat);
      });

      hRoot.add(buildRaidenRightSleeveGroup());
      phoneRigGroup.add(hRoot);
    },
    undefined,
    (err) => {
      console.error('Hand+Phone GLB load error:', err);
    },
  );

  const raycaster = new THREE.Raycaster();
  raycaster.layers.set(2);
  const pointer = new THREE.Vector2();

  function hitPhoneScreen(clientX: number, clientY: number): number {
    if (!phoneRigGroup.visible || phoneProgress < 0.7) return -1;
    const w = domElement.clientWidth || window.innerWidth || 1;
    const h = domElement.clientHeight || window.innerHeight || 1;
    pointer.x = (clientX / w) * 2 - 1;
    pointer.y = -(clientY / h) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObject(phoneScreenMesh, false);
    if (hits.length === 0 || !hits[0].uv) return -1;
    const px = hits[0].uv.x * 512;
    const py = (1.0 - hits[0].uv.y) * 1024;
    // Put Away button or bottom home bar
    if (py >= 896) return 99;
    // Bento Card 0: Hero GitHub
    if (px >= 32 && px <= 480 && py >= 314 && py <= 458) return 0;
    // Bento Middle Row: Tile 1 (Say Hello) & Tile 2 (6 Projects)
    const tileW = (512 - 64 - 16) * 0.5;
    if (py >= 476 && py <= 642) {
      if (px >= 32 && px <= 32 + tileW) return 1;
      if (px >= 32 + tileW + 16 && px <= 480) return 2;
    }
    // Bento Bottom Wide Card: Education / Location
    if (px >= 32 && px <= 480 && py >= 660 && py <= 788) return 3;
    return -1;
  }

  return {
    setOpen(isOpen: boolean) {
      phoneTarget = isOpen ? 1.0 : 0.0;
    },
    isOpen() {
      return phoneTarget > 0.5;
    },
    getProgress() {
      return phoneProgress;
    },
    update(nowSec: number, dt: number) {
      const step = Math.min(dt || 0.016, 0.05) * 2.4;
      if (Math.abs(phoneProgress - phoneTarget) > 0.001) {
        phoneProgress +=
          Math.sign(phoneTarget - phoneProgress) *
          Math.min(Math.abs(phoneTarget - phoneProgress), step);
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

      const now = new Date();
      const minuteKey = `${now.getHours() % 12 || 12}:${String(now.getMinutes()).padStart(2, '0')}`;
      const toastVisible = Boolean(phoneToast && nowSec < phoneToastUntil);
      if (minuteKey !== lastPhoneMinuteKey || toastVisible !== lastPhoneToastVisible) {
        drawPhoneScreen(nowSec);
      }
    },
    handlePointerUp(clientX: number, clientY: number): boolean {
      const idx = hitPhoneScreen(clientX, clientY);
      if (idx === 99) {
        phoneTarget = 0.0;
        onDismiss();
        return true;
      }
      if (idx === 0) {
        copyTextSafely('https://github.com/EN-rain');
        phoneToast = 'Copied github.com/EN-rain';
        phoneToastUntil = performance.now() * 0.001 + 2.6;
        drawPhoneScreen(performance.now() * 0.001);
        return true;
      }
      if (idx === 1) {
        phoneToast = 'Hello sent to Edrian!';
        phoneToastUntil = performance.now() * 0.001 + 2.6;
        drawPhoneScreen(performance.now() * 0.001);
        return true;
      }
      if (idx === 2) {
        phoneToast = 'Open Works on the desk monitor';
        phoneToastUntil = performance.now() * 0.001 + 2.6;
        drawPhoneScreen(performance.now() * 0.001);
        return true;
      }
      if (idx === 3) {
        copyTextSafely('Iloilo City, Philippines');
        phoneToast = 'BSIT · WIT · Iloilo City, PH';
        phoneToastUntil = performance.now() * 0.001 + 2.6;
        drawPhoneScreen(performance.now() * 0.001);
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
    dispose() {
      disposed = true;
      phoneScreenGeo.dispose();
      phoneScreenMat.dispose();
      phoneTex.dispose();
      raidenKimonoTex.dispose();
      for (const g of disposableGeos) g.dispose();
      for (const m of disposableMats) m.dispose();
      for (const t of disposableTexs) t.dispose();
      if (camera.fov !== baseCameraFov) {
        camera.fov = baseCameraFov;
        camera.updateProjectionMatrix();
      }
      camera.remove(phoneRigGroup);
    },
  };
}
