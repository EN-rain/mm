import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { linearHex } from './colorUtils';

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
}

const PHONE_CONTACTS = [
  { label: 'Email', sub: 'your.email@example.com', color: '#ff8ec7', glyph: '@' },
  { label: 'GitHub', sub: 'github.com/yourhandle', color: '#9ee6ff', glyph: '</>' },
  { label: 'Portfolio', sub: 'your-site.dev', color: '#ffd07b', glyph: '★' },
  { label: 'Message', sub: 'Tap to send a quick hi', color: '#c7a4ff', glyph: '✉' },
];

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
  const { camera, domElement, maxAniso, onDismiss } = opts;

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
  let lastPhoneDraw = 0;
  let phoneTarget = 0.0;
  let phoneProgress = 0.0;
  let disposed = false;

  function drawPhoneScreen(nowSec: number) {
    const W = 512;
    const H = 1024;
    const bg = pctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#221530');
    bg.addColorStop(0.55, '#2e1b3d');
    bg.addColorStop(1, '#1c1228');
    pctx.fillStyle = bg;
    pctx.fillRect(0, 0, W, H);

    // Top status bar + speaker pill
    pRoundRect(pctx, W * 0.5 - 58, 22, 116, 22, 11);
    pctx.fillStyle = '#0e0814';
    pctx.fill();

    const d = new Date();
    const hh = d.getHours() % 12 || 12;
    const mm = String(d.getMinutes()).padStart(2, '0');
    pctx.fillStyle = '#fbeaf4';
    pctx.font = '700 24px "Segoe UI", system-ui, sans-serif';
    pctx.fillText(`${hh}:${mm}`, 32, 42);

    // Battery icon
    pctx.strokeStyle = '#fbeaf4';
    pctx.lineWidth = 2.5;
    pRoundRect(pctx, W - 74, 24, 40, 20, 5);
    pctx.stroke();
    pctx.fillStyle = '#72efdd';
    pRoundRect(pctx, W - 70, 28, 30, 12, 3);
    pctx.fill();

    // Profile avatar badge + Header
    const pulse = 0.85 + 0.15 * Math.sin(nowSec * 2.5);
    const avGrad = pctx.createLinearGradient(W * 0.5 - 56, 86, W * 0.5 + 56, 198);
    avGrad.addColorStop(0, '#ff8ec7');
    avGrad.addColorStop(1, '#9d6bff');
    pctx.beginPath();
    pctx.arc(W * 0.5, 146, 54, 0, Math.PI * 2);
    pctx.fillStyle = avGrad;
    pctx.fill();
    pctx.strokeStyle = `rgba(255, 232, 246, ${pulse.toFixed(2)})`;
    pctx.lineWidth = 4;
    pctx.stroke();

    pctx.fillStyle = '#ffffff';
    pctx.font = '700 44px "Segoe UI", system-ui, sans-serif';
    pctx.textAlign = 'center';
    pctx.fillText('♥', W * 0.5, 162);

    pctx.fillStyle = '#ffffff';
    pctx.font = '700 38px "Segoe UI", system-ui, sans-serif';
    pctx.fillText('Contacts', W * 0.5, 248);

    pctx.fillStyle = 'rgba(244, 214, 236, 0.78)';
    pctx.font = '500 20px "Segoe UI", system-ui, sans-serif';
    pctx.fillText('Creative Developer · 3D & WebGL', W * 0.5, 284);
    pctx.textAlign = 'left';

    for (let i = 0; i < PHONE_CONTACTS.length; i++) {
      const c = PHONE_CONTACTS[i];
      const cy = 330 + i * 124;
      const isHov = phoneHoverIdx === i;

      pRoundRect(pctx, 30, cy, W - 60, 106, 22);
      pctx.fillStyle = isHov ? 'rgba(255, 142, 199, 0.24)' : 'rgba(255, 255, 255, 0.08)';
      pctx.fill();
      pctx.strokeStyle = isHov ? c.color : 'rgba(255, 220, 242, 0.20)';
      pctx.lineWidth = isHov ? 2.5 : 1.5;
      pctx.stroke();

      pctx.beginPath();
      pctx.arc(84, cy + 53, 30, 0, Math.PI * 2);
      pctx.fillStyle = c.color;
      pctx.fill();
      pctx.fillStyle = '#22142e';
      pctx.font = '800 22px monospace';
      pctx.textAlign = 'center';
      pctx.fillText(c.glyph, 84, cy + 61);
      pctx.textAlign = 'left';

      pctx.fillStyle = '#ffffff';
      pctx.font = '700 24px "Segoe UI", system-ui, sans-serif';
      pctx.fillText(c.label, 134, cy + 46);

      pctx.fillStyle = 'rgba(242, 220, 238, 0.80)';
      pctx.font = '500 18px "Segoe UI", system-ui, sans-serif';
      pctx.fillText(c.sub, 134, cy + 78);
    }

    if (phoneToast && nowSec < phoneToastUntil) {
      pRoundRect(pctx, 48, 858, W - 96, 60, 30);
      pctx.fillStyle = 'rgba(255, 142, 199, 0.92)';
      pctx.fill();
      pctx.fillStyle = '#24112c';
      pctx.font = '700 20px "Segoe UI", system-ui, sans-serif';
      pctx.textAlign = 'center';
      pctx.fillText(phoneToast, W * 0.5, 895);
      pctx.textAlign = 'left';
    } else {
      pctx.fillStyle = 'rgba(240, 212, 232, 0.55)';
      pctx.font = '500 18px "Segoe UI", system-ui, sans-serif';
      pctx.textAlign = 'center';
      pctx.fillText('Tap bottom bar to put phone away', W * 0.5, 938);
      pctx.textAlign = 'left';
    }

    // Bottom Home / Dismiss bar
    pRoundRect(pctx, W * 0.5 - 88, H - 38, 176, 10, 5);
    pctx.fillStyle = phoneHoverIdx === 99 ? '#ff8ec7' : 'rgba(255, 240, 250, 0.72)';
    pctx.fill();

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
  const phoneScreenMat = new THREE.MeshBasicMaterial({ map: phoneTex });
  const phoneScreenMesh = new THREE.Mesh(phoneScreenGeo, phoneScreenMat);
  phoneScreenMesh.position.set(0.0, 0.0, 0.0047);
  phoneScreenMesh.layers.set(2);
  phoneRigGroup.layers.set(2);
  phoneRigGroup.add(phoneScreenMesh);

  // Load Mita's rigged hand + smartphone GLB on Layer 2 (visible to main camera, hidden from planar mirror vCam)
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
          // Match Mita's full-body anime cel shading so the FPS hand & sleeve never blow out to bright white
          return new THREE.MeshBasicMaterial({
            map: stdMat.map || null,
            color: linearHex(0xf7efea),
          });
        });
        mesh.material = Array.isArray(mesh.material) ? newMats : newMats[0];

        // Subtle 3D BackSide inverted-hull anime outline (#3b1829) matching Mita's body in the mirror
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
      });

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
    if (py >= 920) return 99;
    if (px >= 30 && px <= 482) {
      for (let i = 0; i < PHONE_CONTACTS.length; i++) {
        const cy = 330 + i * 124;
        if (py >= cy && py <= cy + 106) return i;
      }
    }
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
      const vis = phoneProgress > 0.005;
      phoneRigGroup.visible = vis;
      if (!vis) return;

      const k = phoneProgress;
      const e = 1.0 - Math.pow(1.0 - k, 3.0);
      const swayX = Math.sin(nowSec * 1.4) * 0.0022 * e;
      const swayY = Math.cos(nowSec * 1.9) * 0.0018 * e;
      const swayR = Math.sin(nowSec * 1.1) * 0.012 * e;

      phoneRigGroup.position.set(
        0.055 * (1.0 - e) + swayX,
        -0.32 * (1.0 - e) - 0.006 * e + swayY,
        -0.31 * (1.0 - e) - 0.265 * e,
      );
      phoneRigGroup.rotation.set(
        -0.55 * (1.0 - e) + 0.03 * e,
        -0.22 * (1.0 - e) - 0.04 * e + swayR,
        -0.14 * (1.0 - e) + 0.075 * e,
      );

      if (nowSec - lastPhoneDraw >= 0.1) {
        lastPhoneDraw = nowSec;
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
      if (idx >= 0) {
        const c = PHONE_CONTACTS[idx];
        phoneToast = idx === 3 ? 'Quick ping sent! ♥' : `${c.label}: ${c.sub}`;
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
      camera.remove(phoneRigGroup);
    },
  };
}
