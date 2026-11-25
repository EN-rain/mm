import * as THREE from 'three';
import { linearHex } from './colorUtils';

export interface MonitorOSController {
  worksCamPos: THREE.Vector3;
  worksCamTarget: THREE.Vector3;
  update: (nowSec: number) => void;
  handlePointerUp: (clientX: number, clientY: number) => boolean;
  handlePointerMove: (clientX: number, clientY: number) => boolean;
  dispose: () => void;
}

interface MonitorOSOptions {
  roomRoot: THREE.Object3D;
  camera: THREE.PerspectiveCamera;
  domElement: HTMLCanvasElement;
  maxAniso: number;
  monitorTransform?: THREE.Matrix4;
}

interface WorkItem {
  id: string;
  title: string;
  tag: string;
  desc: string;
  accent: string;
  mode: 'room' | 'book' | 'shader' | 'waves';
}

interface DesktopApp {
  label: string;
  workIdx: number;
  bg0: string;
  bg1: string;
  glyph: 'cube' | 'book' | 'spark' | 'wave';
}

type MonitorHitTarget =
  | { kind: 'start' }
  | { kind: 'startBg' }
  | { kind: 'startApp'; idx: number }
  | { kind: 'icon'; idx: number }
  | { kind: 'taskApp'; idx: number }
  | { kind: 'winClose' }
  | { kind: 'winMin' };

const WORKS_ITEMS: WorkItem[] = [
  {
    id: '01',
    title: "Mita's Bedroom 3D",
    tag: 'THREE.JS · CYCLES GI · GLSL',
    desc: 'Full-room real-time WebGL scene with baked global illumination, dusty-rose SSAO, and anime ink outlines.',
    accent: '#ff8ec7',
    mode: 'room',
  },
  {
    id: '02',
    title: 'Hardcover Book Engine',
    tag: 'PARAMETRIC MESH · 4-PAGE RIG',
    desc: 'Continuous beveled cover with French grooves, woven headbands, gull-wing pages, and polar-arc page turns.',
    accent: '#f7c873',
    mode: 'book',
  },
  {
    id: '03',
    title: 'Anime Post-Process',
    tag: 'GLSL SHADERS · MULTI-PASS',
    desc: '3-pass depth/normal outline extraction, 16-tap window bloom, and pastel filmic color grading.',
    accent: '#8ee3ff',
    mode: 'shader',
  },
  {
    id: '04',
    title: 'Interactive Shader Lab',
    tag: 'CREATIVE CODING · WEBGL',
    desc: 'Real-time procedural wave interference, kinetic typography, and interactive canvas micro-simulations.',
    accent: '#c7a4ff',
    mode: 'waves',
  },
];

const DESKTOP_APPS: DesktopApp[] = [
  { label: 'Bedroom 3D', workIdx: 0, bg0: '#ff7eb6', bg1: '#c84b96', glyph: 'cube' },
  { label: 'Book Engine', workIdx: 1, bg0: '#ffd07b', bg1: '#d98a36', glyph: 'book' },
  { label: 'Shaders', workIdx: 2, bg0: '#72e0ff', bg1: '#3a88e8', glyph: 'spark' },
  { label: 'Wave Lab', workIdx: 3, bg0: '#c79dff', bg1: '#7a4de8', glyph: 'wave' },
];

function roundRectPath(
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

function drawAppGlyph(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  app: DesktopApp,
) {
  const half = size * 0.5;
  const grad = ctx.createLinearGradient(cx - half, cy - half, cx + half, cy + half);
  grad.addColorStop(0, app.bg0);
  grad.addColorStop(1, app.bg1);
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 4;
  roundRectPath(ctx, cx - half, cy - half, size, size, size * 0.26);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();

  roundRectPath(ctx, cx - half + 2, cy - half + 2, size - 4, size * 0.44, size * 0.22);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.fill();

  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';
  ctx.lineWidth = Math.max(1.8, size * 0.055);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const s = size * 0.28;

  if (app.glyph === 'cube') {
    ctx.beginPath();
    ctx.moveTo(cx, cy - s);
    ctx.lineTo(cx + s * 0.9, cy - s * 0.45);
    ctx.lineTo(cx + s * 0.9, cy + s * 0.5);
    ctx.lineTo(cx, cy + s);
    ctx.lineTo(cx - s * 0.9, cy + s * 0.5);
    ctx.lineTo(cx - s * 0.9, cy - s * 0.45);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.9, cy - s * 0.45);
    ctx.lineTo(cx, cy + s * 0.05);
    ctx.lineTo(cx + s * 0.9, cy - s * 0.45);
    ctx.moveTo(cx, cy + s * 0.05);
    ctx.lineTo(cx, cy + s);
    ctx.stroke();
  } else if (app.glyph === 'book') {
    ctx.beginPath();
    ctx.moveTo(cx, cy - s * 0.55);
    ctx.quadraticCurveTo(cx - s * 0.55, cy - s * 0.85, cx - s * 0.95, cy - s * 0.45);
    ctx.lineTo(cx - s * 0.95, cy + s * 0.55);
    ctx.quadraticCurveTo(cx - s * 0.5, cy + s * 0.25, cx, cy + s * 0.6);
    ctx.quadraticCurveTo(cx + s * 0.5, cy + s * 0.25, cx + s * 0.95, cy + s * 0.55);
    ctx.lineTo(cx + s * 0.95, cy - s * 0.45);
    ctx.quadraticCurveTo(cx + s * 0.55, cy - s * 0.85, cx, cy - s * 0.55);
    ctx.moveTo(cx, cy - s * 0.55);
    ctx.lineTo(cx, cy + s * 0.6);
    ctx.stroke();
  } else if (app.glyph === 'spark') {
    ctx.beginPath();
    ctx.moveTo(cx, cy - s * 1.05);
    ctx.quadraticCurveTo(cx + s * 0.12, cy - s * 0.12, cx + s * 1.05, cy);
    ctx.quadraticCurveTo(cx + s * 0.12, cy + s * 0.12, cx, cy + s * 1.05);
    ctx.quadraticCurveTo(cx - s * 0.12, cy + s * 0.12, cx - s * 1.05, cy);
    ctx.quadraticCurveTo(cx - s * 0.12, cy - s * 0.12, cx, cy - s * 1.05);
    ctx.fill();
  } else {
    ctx.beginPath();
    for (let k = -10; k <= 10; k++) {
      const t = k / 10;
      const px = cx + t * s * 0.98;
      const py = cy + Math.sin(t * Math.PI * 1.5) * s * 0.58;
      if (k === -10) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
}

export function createMonitorOS(opts: MonitorOSOptions): MonitorOSController {
  const { roomRoot, camera, domElement, maxAniso, monitorTransform } = opts;

  const scrCenter = new THREE.Vector3(-2.1703, 1.013, 1.6147);
  const scrRight = new THREE.Vector3(-0.07704, 0.0, -0.99703).normalize();
  const scrUp = new THREE.Vector3(-0.15482, 0.98787, 0.01196).normalize();
  const scrNormal = new THREE.Vector3(0.98493, 0.15529, -0.07611).normalize();
  if (monitorTransform) {
    scrCenter.applyMatrix4(monitorTransform);
    const rotMat = new THREE.Matrix4().extractRotation(monitorTransform);
    scrRight.applyMatrix4(rotMat).normalize();
    scrUp.applyMatrix4(rotMat).normalize();
    scrNormal.applyMatrix4(rotMat).normalize();
  }
  const scrW = 0.5915;
  const scrH = 0.3587;

  const scrWorldCenter = scrCenter.clone().add(roomRoot.position);
  const worksCamTarget = scrWorldCenter.clone();
  const worksCamPos = scrWorldCenter
    .clone()
    .addScaledVector(scrNormal, 0.72)
    .addScaledVector(scrUp, 0.015);

  // Soft screen glow light illuminating desk & keyboard (calibrated for r175 physical attenuation)
  const monitorLight = new THREE.PointLight(linearHex(0xffb4df), 0.08 * Math.PI, 1.2, 1.0);
  monitorLight.position.copy(scrCenter).addScaledVector(scrNormal, 0.12);
  roomRoot.add(monitorLight);

  const monCanvas = document.createElement('canvas');
  monCanvas.width = 1024;
  monCanvas.height = 576;
  const mctx = monCanvas.getContext('2d')!;
  const monTex = new THREE.CanvasTexture(monCanvas);
  monTex.colorSpace = THREE.SRGBColorSpace;
  monTex.anisotropy = Math.min(maxAniso, 8);

  const monGeo = new THREE.PlaneGeometry(scrW, scrH);
  const monMat = new THREE.MeshBasicMaterial({ map: monTex });
  const monMesh = new THREE.Mesh(monGeo, monMat);
  const monBasis = new THREE.Matrix4().makeBasis(scrRight, scrUp, scrNormal);
  monMesh.position.copy(scrCenter);
  monMesh.quaternion.setFromRotationMatrix(monBasis);
  roomRoot.add(monMesh);

  let activeWorkIdx = 0;
  let hoverTarget: MonitorHitTarget | null = null;
  let winOpen = false;
  let startMenuOpen = false;
  let lastMonDraw = 0;
  let lastClockMin = -1;
  let lastClockCheck = 0;

  const monWorldSphere = new THREE.Sphere(scrWorldCenter.clone(), Math.hypot(scrW, scrH) * 0.5 + 0.08);
  const monProjScreen = new THREE.Matrix4();
  const monFrustum = new THREE.Frustum();

  function sameHitTarget(a: MonitorHitTarget | null, b: MonitorHitTarget | null): boolean {
    if (a === b) return true;
    if (!a || !b || a.kind !== b.kind) return false;
    if ('idx' in a && 'idx' in b) return a.idx === b.idx;
    return true;
  }

  function drawMonitorOS(nowSec: number) {
    const W = 1024;
    const H = 576;
    const TB_H = 48;
    const item = WORKS_ITEMS[activeWorkIdx];

    mctx.fillStyle = '#1f2436';
    mctx.fillRect(0, 0, W, H);

    const dNow = new Date();
    lastClockMin = dNow.getMinutes();
    const h12 = dNow.getHours() % 12 || 12;
    const ampm = dNow.getHours() >= 12 ? 'PM' : 'AM';
    const mmStr = String(lastClockMin).padStart(2, '0');

    // Desktop App Icons
    for (let i = 0; i < DESKTOP_APPS.length; i++) {
      const app = DESKTOP_APPS[i];
      const ix = 22;
      const iy = 22 + i * 108;
      const iw = 96;
      const ih = 94;
      const isHov = hoverTarget !== null && hoverTarget.kind === 'icon' && hoverTarget.idx === i;
      const isSel = winOpen && activeWorkIdx === app.workIdx;

      if (isHov || isSel) {
        roundRectPath(mctx, ix, iy, iw, ih, 10);
        mctx.fillStyle = isHov ? 'rgba(255, 255, 255, 0.18)' : 'rgba(255, 255, 255, 0.10)';
        mctx.fill();
        mctx.strokeStyle = 'rgba(255, 255, 255, 0.30)';
        mctx.lineWidth = 1;
        mctx.stroke();
      }

      drawAppGlyph(mctx, ix + iw * 0.5, iy + 34, 48, app);

      mctx.font = '600 12.5px "Segoe UI", system-ui, sans-serif';
      mctx.textAlign = 'center';
      mctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
      mctx.fillText(app.label, ix + iw * 0.5 + 1, iy + 81);
      mctx.fillStyle = '#ffffff';
      mctx.fillText(app.label, ix + iw * 0.5, iy + 80);
      mctx.textAlign = 'left';
    }

    // Floating App Window
    if (winOpen) {
      const wx = 196;
      const wy = 46;
      const ww = 660;
      const wh = 446;
      const appInfo = DESKTOP_APPS[activeWorkIdx];

      mctx.save();
      mctx.shadowColor = 'rgba(8, 4, 18, 0.62)';
      mctx.shadowBlur = 28;
      mctx.shadowOffsetY = 10;
      roundRectPath(mctx, wx, wy, ww, wh, 14);
      mctx.fillStyle = 'rgba(24, 19, 38, 0.94)';
      mctx.fill();
      mctx.restore();

      roundRectPath(mctx, wx, wy, ww, wh, 14);
      mctx.strokeStyle = 'rgba(255, 224, 246, 0.26)';
      mctx.lineWidth = 1.4;
      mctx.stroke();

      mctx.save();
      roundRectPath(mctx, wx, wy, ww, wh, 14);
      mctx.clip();

      mctx.fillStyle = 'rgba(18, 14, 30, 0.96)';
      mctx.fillRect(wx, wy, ww, 40);
      mctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      mctx.fillRect(wx, wy + 39, ww, 1);

      drawAppGlyph(mctx, wx + 22, wy + 20, 20, appInfo);
      mctx.fillStyle = '#ffffff';
      mctx.font = '600 13.5px "Segoe UI", system-ui, sans-serif';
      mctx.fillText(item.title, wx + 40, wy + 25);

      const minHov = hoverTarget !== null && hoverTarget.kind === 'winMin';
      const clsHov = hoverTarget !== null && hoverTarget.kind === 'winClose';
      if (minHov) {
        mctx.fillStyle = 'rgba(255,255,255,0.12)';
        mctx.fillRect(wx + ww - 84, wy, 42, 39);
      }
      if (clsHov) {
        mctx.fillStyle = '#e81123';
        mctx.fillRect(wx + ww - 42, wy, 42, 39);
      }
      mctx.strokeStyle = '#f0e4f2';
      mctx.lineWidth = 1.6;
      mctx.beginPath();
      mctx.moveTo(wx + ww - 69, wy + 21);
      mctx.lineTo(wx + ww - 57, wy + 21);
      mctx.stroke();
      mctx.beginPath();
      mctx.moveTo(wx + ww - 27, wy + 14);
      mctx.lineTo(wx + ww - 15, wy + 26);
      mctx.moveTo(wx + ww - 15, wy + 14);
      mctx.lineTo(wx + ww - 27, wy + 26);
      mctx.stroke();

      // Live animated app canvas stage
      const vx = wx + 22;
      const vy = wy + 56;
      const vw = ww - 44;
      const vh = 248;
      const vGrad = mctx.createRadialGradient(
        vx + vw * 0.5,
        vy + vh * 0.5,
        14,
        vx + vw * 0.5,
        vy + vh * 0.5,
        vw * 0.58,
      );
      vGrad.addColorStop(0, 'rgba(128, 70, 158, 0.42)');
      vGrad.addColorStop(1, 'rgba(12, 9, 22, 0.96)');
      roundRectPath(mctx, vx, vy, vw, vh, 10);
      mctx.fillStyle = vGrad;
      mctx.fill();
      mctx.strokeStyle = 'rgba(255, 214, 242, 0.16)';
      mctx.stroke();

      mctx.save();
      roundRectPath(mctx, vx, vy, vw, vh, 10);
      mctx.clip();

      const cx = vx + vw * 0.5;
      const cyV = vy + vh * 0.52;
      if (item.mode === 'room') {
        const ang = nowSec * 0.75;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const pts = [
          [-1, -0.6, -1],
          [1, -0.6, -1],
          [1, -0.6, 1],
          [-1, -0.6, 1],
          [-1, 0.6, -1],
          [1, 0.6, -1],
          [1, 0.6, 1],
          [-1, 0.6, 1],
        ].map((p) => {
          const x = p[0] * ca - p[2] * sa;
          const z = p[0] * sa + p[2] * ca + 3.4;
          const y = p[1] * 0.94 - z * 0.08;
          const s = 195 / z;
          return [cx + x * s, cyV - y * s];
        });
        const edges = [
          [0, 1],
          [1, 2],
          [2, 3],
          [3, 0],
          [4, 5],
          [5, 6],
          [6, 7],
          [7, 4],
          [0, 4],
          [1, 5],
          [2, 6],
          [3, 7],
        ];
        mctx.strokeStyle = item.accent;
        mctx.lineWidth = 2.2;
        edges.forEach((e) => {
          mctx.beginPath();
          mctx.moveTo(pts[e[0]][0], pts[e[0]][1]);
          mctx.lineTo(pts[e[1]][0], pts[e[1]][1]);
          mctx.stroke();
        });
      } else if (item.mode === 'book') {
        const turnT = (Math.sin(nowSec * 1.8) + 1) * 0.5;
        mctx.strokeStyle = 'rgba(255, 225, 170, 0.45)';
        mctx.lineWidth = 2;
        for (let layer = 0; layer < 4; layer++) {
          mctx.beginPath();
          for (let i = -30; i <= 30; i++) {
            const u = Math.abs(i) / 30;
            const x = cx + i * 6.5;
            const y = cyV + 54 - layer * 7 - Math.sin(Math.pow(u, 0.65) * Math.PI) * 36;
            if (i === -30) mctx.moveTo(x, y);
            else mctx.lineTo(x, y);
          }
          mctx.stroke();
        }
        const phi = turnT * Math.PI;
        mctx.strokeStyle = item.accent;
        mctx.lineWidth = 3.2;
        mctx.beginPath();
        for (let i = 0; i <= 24; i++) {
          const u = i / 24;
          const r = u * 176;
          const a = phi - Math.sin(phi) * 0.35 * u;
          const x = cx + Math.cos(a) * r;
          const y = cyV + 30 - Math.sin(a) * r * 0.85;
          if (i === 0) mctx.moveTo(x, y);
          else mctx.lineTo(x, y);
        }
        mctx.stroke();
      } else if (item.mode === 'shader') {
        for (let b = 0; b < 28; b++) {
          const hBar = 28 + 88 * Math.pow(0.5 + 0.5 * Math.sin(nowSec * 3.0 + b * 0.38), 1.6);
          mctx.fillStyle =
            b % 2 === 0 ? 'rgba(114, 224, 255, 0.72)' : 'rgba(255, 142, 199, 0.62)';
          mctx.fillRect(vx + 22 + b * 20.5, vy + vh - 20 - hBar, 12, hBar);
        }
      } else {
        for (let wv = 0; wv < 5; wv++) {
          mctx.beginPath();
          mctx.strokeStyle = wv % 2 === 0 ? '#c7a4ff' : '#ff8ec7';
          mctx.lineWidth = 2.4;
          for (let x = 0; x <= vw; x += 8) {
            const t = x / vw;
            const y =
              cyV +
              Math.sin(t * 9.0 + nowSec * 2.4 + wv * 0.9) * (30 + wv * 10) * Math.sin(t * Math.PI);
            if (x === 0) mctx.moveTo(vx + x, y);
            else mctx.lineTo(vx + x, y);
          }
          mctx.stroke();
        }
      }
      mctx.restore();

      mctx.fillStyle = item.accent;
      mctx.font = '700 12px monospace';
      mctx.fillText(item.tag, vx, vy + vh + 28);

      mctx.fillStyle = '#ffffff';
      mctx.font = '700 22px "Segoe UI", system-ui, sans-serif';
      mctx.fillText(item.title, vx, vy + vh + 56);

      mctx.fillStyle = 'rgba(240, 224, 240, 0.85)';
      mctx.font = '400 14.5px "Segoe UI", system-ui, sans-serif';
      const words = item.desc.split(' ');
      let line = '';
      let ly = vy + vh + 82;
      for (let w = 0; w < words.length; w++) {
        const test = line ? `${line} ${words[w]}` : words[w];
        if (mctx.measureText(test).width > vw - 8) {
          mctx.fillText(line, vx, ly);
          line = words[w];
          ly += 21;
        } else {
          line = test;
        }
      }
      if (line) mctx.fillText(line, vx, ly);

      mctx.restore();
    }

    // Windows 11 Frosted Start Menu
    if (startMenuOpen) {
      const sx = 322;
      const sy = 258;
      const sw = 380;
      const sh = 258;
      mctx.save();
      mctx.shadowColor = 'rgba(0,0,0,0.55)';
      mctx.shadowBlur = 24;
      roundRectPath(mctx, sx, sy, sw, sh, 14);
      mctx.fillStyle = 'rgba(26, 20, 42, 0.96)';
      mctx.fill();
      mctx.restore();
      roundRectPath(mctx, sx, sy, sw, sh, 14);
      mctx.strokeStyle = 'rgba(255, 224, 248, 0.24)';
      mctx.lineWidth = 1.2;
      mctx.stroke();

      mctx.fillStyle = 'rgba(245, 232, 246, 0.85)';
      mctx.font = '700 13px "Segoe UI", system-ui, sans-serif';
      mctx.fillText('Pinned Apps', sx + 24, sy + 32);

      for (let i = 0; i < DESKTOP_APPS.length; i++) {
        const app = DESKTOP_APPS[i];
        const col = i % 2;
        const row = Math.floor(i / 2);
        const bx = sx + 22 + col * 172;
        const by = sy + 48 + row * 94;
        roundRectPath(mctx, bx, by, 162, 82, 10);
        mctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
        mctx.fill();
        drawAppGlyph(mctx, bx + 34, by + 41, 38, app);
        mctx.fillStyle = '#ffffff';
        mctx.font = '600 13.5px "Segoe UI", system-ui, sans-serif';
        mctx.fillText(app.label, bx + 64, by + 46);
      }
    }

    // Centered Frosted Taskbar
    const ty = H - TB_H;
    mctx.fillStyle = 'rgba(16, 13, 28, 0.84)';
    mctx.fillRect(0, ty, W, TB_H);
    mctx.fillStyle = 'rgba(255, 228, 248, 0.16)';
    mctx.fillRect(0, ty, W, 1);

    const startX = 344;
    const startY = ty + 8;
    if ((hoverTarget !== null && hoverTarget.kind === 'start') || startMenuOpen) {
      roundRectPath(mctx, startX, startY, 34, 32, 7);
      mctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      mctx.fill();
    }
    mctx.fillStyle = '#72d6ff';
    mctx.fillRect(startX + 8, startY + 7, 8, 8);
    mctx.fillRect(startX + 18, startY + 7, 8, 8);
    mctx.fillRect(startX + 8, startY + 17, 8, 8);
    mctx.fillRect(startX + 18, startY + 17, 8, 8);

    // Search pill
    roundRectPath(mctx, 388, ty + 9, 152, 30, 15);
    mctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
    mctx.fill();
    mctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    mctx.lineWidth = 1;
    mctx.stroke();
    mctx.fillStyle = 'rgba(240, 226, 242, 0.65)';
    mctx.font = '500 12.5px "Segoe UI", system-ui, sans-serif';
    mctx.fillText('Search...', 408, ty + 28);

    // Pinned taskbar icons
    for (let i = 0; i < DESKTOP_APPS.length; i++) {
      const bx = 552 + i * 40;
      const isAct = winOpen && activeWorkIdx === i;
      const isHov = hoverTarget !== null && hoverTarget.kind === 'taskApp' && hoverTarget.idx === i;
      if (isAct || isHov) {
        roundRectPath(mctx, bx, ty + 7, 34, 34, 7);
        mctx.fillStyle = isAct ? 'rgba(255, 255, 255, 0.15)' : 'rgba(255, 255, 255, 0.09)';
        mctx.fill();
      }
      drawAppGlyph(mctx, bx + 17, ty + 23, 22, DESKTOP_APPS[i]);
      if (isAct) {
        mctx.fillStyle = DESKTOP_APPS[i].bg0;
        roundRectPath(mctx, bx + 10, ty + TB_H - 4, 14, 3, 1.5);
        mctx.fill();
      }
    }

    // System Tray
    const mo = dNow.getMonth() + 1;
    const dy = dNow.getDate();
    const yr = dNow.getFullYear();
    mctx.strokeStyle = 'rgba(245, 232, 245, 0.85)';
    mctx.lineWidth = 1.6;
    mctx.beginPath();
    mctx.arc(886, ty + 28, 8, Math.PI * 1.25, Math.PI * 1.75);
    mctx.stroke();
    mctx.beginPath();
    mctx.arc(886, ty + 28, 4.5, Math.PI * 1.25, Math.PI * 1.75);
    mctx.stroke();
    mctx.strokeRect(904, ty + 19, 18, 10);
    mctx.fillStyle = '#72efdd';
    mctx.fillRect(906, ty + 21, 13, 6);

    mctx.fillStyle = '#f8edf6';
    mctx.textAlign = 'right';
    mctx.font = '600 12px "Segoe UI", system-ui, sans-serif';
    mctx.fillText(`${h12}:${mmStr} ${ampm}`, W - 16, ty + 21);
    mctx.fillStyle = 'rgba(235, 218, 235, 0.78)';
    mctx.font = '500 11px "Segoe UI", system-ui, sans-serif';
    mctx.fillText(`${mo}/${dy}/${yr}`, W - 16, ty + 37);
    mctx.textAlign = 'left';

    monTex.needsUpdate = true;
  }

  drawMonitorOS(0);

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();

  function hitMonitorTarget(clientX: number, clientY: number): MonitorHitTarget | null {
    const w = domElement.clientWidth || window.innerWidth || 1;
    const h = domElement.clientHeight || window.innerHeight || 1;
    pointer.x = (clientX / w) * 2 - 1;
    pointer.y = -(clientY / h) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObject(monMesh, false);
    if (hits.length === 0 || !hits[0].uv) return null;
    const cx = hits[0].uv.x * 1024;
    const cy = (1.0 - hits[0].uv.y) * 576;

    if (cy >= 528) {
      if (cx >= 344 && cx <= 378) return { kind: 'start' };
      for (let i = 0; i < DESKTOP_APPS.length; i++) {
        const bx = 552 + i * 40;
        if (cx >= bx && cx <= bx + 34) return { kind: 'taskApp', idx: i };
      }
      return null;
    }

    if (startMenuOpen && cx >= 322 && cx <= 702 && cy >= 258 && cy <= 516) {
      for (let i = 0; i < DESKTOP_APPS.length; i++) {
        const col = i % 2;
        const row = Math.floor(i / 2);
        const bx = 344 + col * 172;
        const by = 306 + row * 94;
        if (cx >= bx && cx <= bx + 162 && cy >= by && cy <= by + 82) {
          return { kind: 'startApp', idx: i };
        }
      }
      return { kind: 'startBg' };
    }

    if (winOpen && cx >= 196 && cx <= 856 && cy >= 46 && cy <= 492) {
      if (cy <= 86) {
        if (cx >= 814) return { kind: 'winClose' };
        if (cx >= 772) return { kind: 'winMin' };
      }
      return null;
    }

    if (cx >= 22 && cx <= 118) {
      for (let i = 0; i < DESKTOP_APPS.length; i++) {
        const iy = 22 + i * 108;
        if (cy >= iy && cy <= iy + 94) return { kind: 'icon', idx: i };
      }
    }
    return null;
  }

  return {
    worksCamPos,
    worksCamTarget,
    update(nowSec: number) {
      if (winOpen) {
        // Only animate the 1024x576 canvas at 30fps while the monitor is inside the camera frustum
        if (nowSec - lastMonDraw >= 0.033) {
          camera.updateMatrixWorld();
          monProjScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
          monFrustum.setFromProjectionMatrix(monProjScreen);
          if (monFrustum.intersectsSphere(monWorldSphere)) {
            lastMonDraw = nowSec;
            drawMonitorOS(nowSec);
          }
        }
      } else if (nowSec - lastClockCheck >= 1.0) {
        // Static desktop: only re-upload texture once per minute when the taskbar clock ticks
        lastClockCheck = nowSec;
        if (new Date().getMinutes() !== lastClockMin) {
          lastMonDraw = nowSec;
          drawMonitorOS(nowSec);
        }
      }
    },
    handlePointerUp(clientX: number, clientY: number): boolean {
      const hit = hitMonitorTarget(clientX, clientY);
      if (!hit) {
        if (startMenuOpen) {
          startMenuOpen = false;
          drawMonitorOS(performance.now() * 0.001);
        }
        return false;
      }
      if (hit.kind === 'start') {
        startMenuOpen = !startMenuOpen;
      } else if (hit.kind === 'startApp' || hit.kind === 'icon') {
        activeWorkIdx = hit.idx;
        winOpen = true;
        startMenuOpen = false;
      } else if (hit.kind === 'taskApp') {
        if (winOpen && activeWorkIdx === hit.idx) {
          winOpen = false;
        } else {
          activeWorkIdx = hit.idx;
          winOpen = true;
        }
        startMenuOpen = false;
      } else if (hit.kind === 'winMin' || hit.kind === 'winClose') {
        winOpen = false;
        startMenuOpen = false;
      }
      drawMonitorOS(performance.now() * 0.001);
      return true;
    },
    handlePointerMove(clientX: number, clientY: number): boolean {
      const hit = hitMonitorTarget(clientX, clientY);
      if (!sameHitTarget(hoverTarget, hit)) {
        hoverTarget = hit;
        drawMonitorOS(performance.now() * 0.001);
      }
      return hit !== null;
    },
    dispose() {
      monGeo.dispose();
      monMat.dispose();
      monTex.dispose();
      roomRoot.remove(monMesh);
      roomRoot.remove(monitorLight);
    },
  };
}
