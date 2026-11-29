import * as THREE from 'three';
import { linearHex } from './colorUtils';
import type { DesktopSyncedState, MonitorPowerState, MonitorViewportRect } from '../types/scene';
import { DESKTOP_APPS, type DesktopAppId } from '../components/desktop/types';
import { bedroomAudio } from './bedroomAudio';
import {
  createInitialDesktopSyncedState,
  DESKTOP_FONT_STACK,
  DESKTOP_WALLPAPER_URL,
  DESKTOP_WORKAREA_H,
  formatDesktopClock,
  MONITOR_BOOT_DURATION_MS,
  MONITOR_TASKBAR_H,
  MONITOR_VIRTUAL_H,
  MONITOR_VIRTUAL_W,
  DEFAULT_WIN_SIZE,
} from './desktopLayout';

export { MONITOR_TASKBAR_H, MONITOR_VIRTUAL_H, MONITOR_VIRTUAL_W };

export interface MonitorOSController {
  worksCamPos: THREE.Vector3;
  worksCamTarget: THREE.Vector3;
  mobileWorksCamPos: THREE.Vector3;
  mobileWorksCamTarget: THREE.Vector3;
  update: (nowSec: number, overlayOccluded?: boolean) => void;
  powerOn: () => void;
  getPowerState: () => MonitorPowerState;
  setActiveApp: (appId: DesktopAppId | null) => void;
  syncDesktopState: (state: DesktopSyncedState) => void;
  getViewportRect: () => MonitorViewportRect | null;
  hitScreen: (clientX: number, clientY: number) => boolean;
  clearHover: () => void;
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
  onOpenApp?: (appId: DesktopAppId) => void;
  onPowerChange?: (state: MonitorPowerState, bootStartedAtMs: number | null) => void;
}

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

function drawAppIconTile(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  radius: number,
  iconBg: string,
  accent: string,
  glyph: string,
  img?: HTMLImageElement,
) {
  const x = cx - size * 0.5;
  const y = cy - size * 0.5;

  ctx.save();
  roundRectPath(ctx, x, y, size, size, radius);
  ctx.fillStyle = iconBg;
  ctx.fill();
  ctx.clip();

  if (img && img.complete && img.naturalWidth > 0) {
    const scale = Math.max(size / img.naturalWidth, size / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    ctx.drawImage(img, cx - dw * 0.5, cy - dh * 0.5, dw, dh);
  } else {
    ctx.fillStyle = accent || '#ffffff';
    ctx.font = `700 ${Math.round(size * 0.34)}px ${DESKTOP_FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(glyph, cx, cy + 1);
  }
  ctx.restore();

  roundRectPath(ctx, x, y, size, size, radius);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
}

export function createMonitorOS(opts: MonitorOSOptions): MonitorOSController {
  const { roomRoot, camera, domElement, maxAniso, monitorTransform, onOpenApp, onPowerChange } = opts;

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
  const worksCamPos = scrWorldCenter.clone().addScaledVector(scrNormal, 0.425);

  // Mobile-only Works framing centered perpendicularly over the 2x3 app icons cluster
  // (virtual icons span x: 24..244, y: 24..344 inside 1024x620 -> center (134, 184))
  const mobileIconOffsetRight = ((134 - MONITOR_VIRTUAL_W * 0.5) / MONITOR_VIRTUAL_W) * scrW + 0.005;
  const mobileIconOffsetUp = ((MONITOR_VIRTUAL_H * 0.5 - 184) / MONITOR_VIRTUAL_H) * scrH - 0.012;
  const mobileWorksCamTarget = scrWorldCenter
    .clone()
    .addScaledVector(scrRight, mobileIconOffsetRight)
    .addScaledVector(scrUp, mobileIconOffsetUp);
  const mobileWorksCamPos = mobileWorksCamTarget.clone().addScaledVector(scrNormal, 0.34);

  // Precompute the 4 world-space screen corners for pixel-exact HTML overlay projection
  const cornerTL = scrWorldCenter
    .clone()
    .addScaledVector(scrRight, -scrW * 0.5)
    .addScaledVector(scrUp, scrH * 0.5);
  const cornerTR = scrWorldCenter
    .clone()
    .addScaledVector(scrRight, scrW * 0.5)
    .addScaledVector(scrUp, scrH * 0.5);
  const cornerBL = scrWorldCenter
    .clone()
    .addScaledVector(scrRight, -scrW * 0.5)
    .addScaledVector(scrUp, -scrH * 0.5);
  const cornerBR = scrWorldCenter
    .clone()
    .addScaledVector(scrRight, scrW * 0.5)
    .addScaledVector(scrUp, -scrH * 0.5);
  const projTmp = [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
  ];

  // Soft neutral monitor glow on desk & keyboard (starts at 0 while PC is powered off on 1st visit)
  const FULL_MONITOR_LIGHT = 0.045 * Math.PI;
  const monitorLight = new THREE.PointLight(linearHex(0xfff1e2), 0, 1.2, 1.0);
  monitorLight.position.copy(scrCenter).addScaledVector(scrNormal, 0.12);
  roomRoot.add(monitorLight);

  // 2x Retina backing store for 1024x620 virtual resolution (matches scrW/scrH = 1.649 aspect ratio 1:1)
  const DPR_SCALE = 2;
  const monCanvas = document.createElement('canvas');
  monCanvas.width = MONITOR_VIRTUAL_W * DPR_SCALE;
  monCanvas.height = MONITOR_VIRTUAL_H * DPR_SCALE;
  const mctx = monCanvas.getContext('2d')!;
  const monTex = new THREE.CanvasTexture(monCanvas);
  monTex.colorSpace = THREE.SRGBColorSpace;
  monTex.generateMipmaps = false;
  monTex.minFilter = THREE.LinearFilter;
  monTex.magFilter = THREE.LinearFilter;
  monTex.anisotropy = Math.min(maxAniso, 8);

  const monGeo = new THREE.PlaneGeometry(scrW, scrH);
  // Alpha = 0.0 tags screen pixels to bypass post-process shader (no bloom, tint, SSAO, or ink outlines)
  const monMat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: monTex },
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
  const monMesh = new THREE.Mesh(monGeo, monMat);
  const monBasis = new THREE.Matrix4().makeBasis(scrRight, scrUp, scrNormal);
  monMesh.position.copy(scrCenter);
  monMesh.quaternion.setFromRotationMatrix(monBasis);
  roomRoot.add(monMesh);

  let hoverIdx = -1;
  let powerState: MonitorPowerState = 'off';
  let bootStartedAtMs: number | null = null;
  let desktopState: DesktopSyncedState = createInitialDesktopSyncedState();
  let lastMinuteKey = '';
  const iconImages = new Map<DesktopAppId, HTMLImageElement>();

  function getIconRect(appId: DesktopAppId) {
    const pos = desktopState.iconPositions[appId];
    return {
      x: pos.x,
      y: pos.y,
      w: 104,
      h: 96,
    };
  }

  function fillPoly(pts: Array<[number, number]>, color: string) {
    mctx.fillStyle = color;
    mctx.beginPath();
    mctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      mctx.lineTo(pts[i][0], pts[i][1]);
    }
    mctx.closePath();
    mctx.fill();
  }

  let wallpaperCache: HTMLCanvasElement | null = null;
  const wallpaperImg = new Image();
  wallpaperImg.onload = () => {
    wallpaperCache = null;
    drawMonitorOS();
  };
  wallpaperImg.src = DESKTOP_WALLPAPER_URL;

  function drawDesktopWallpaper() {
    // Minimalistic twilight plum-lavender atmospheric wallpaper cached at 2x Retina
    const h = MONITOR_VIRTUAL_H - MONITOR_TASKBAR_H;
    if (!wallpaperCache) {
      wallpaperCache = document.createElement('canvas');
      wallpaperCache.width = MONITOR_VIRTUAL_W * DPR_SCALE;
      wallpaperCache.height = h * DPR_SCALE;
      const wctx = wallpaperCache.getContext('2d');
      if (wctx) {
        wctx.setTransform(DPR_SCALE, 0, 0, DPR_SCALE, 0, 0);
        const bgGrad = wctx.createLinearGradient(0, 0, MONITOR_VIRTUAL_W, h);
        bgGrad.addColorStop(0, '#1d172e');
        bgGrad.addColorStop(0.55, '#41355e');
        bgGrad.addColorStop(1, '#7d5472');
        wctx.fillStyle = bgGrad;
        wctx.fillRect(0, 0, MONITOR_VIRTUAL_W, h);

        if (wallpaperImg.complete && wallpaperImg.naturalWidth > 0) {
          const scale = Math.max(
            MONITOR_VIRTUAL_W / wallpaperImg.naturalWidth,
            h / wallpaperImg.naturalHeight,
          );
          const dw = wallpaperImg.naturalWidth * scale;
          const dh = wallpaperImg.naturalHeight * scale;
          const dx = (MONITOR_VIRTUAL_W - dw) * 0.5;
          const dy = (h - dh) * 0.5;
          wctx.drawImage(wallpaperImg, dx, dy, dw, dh);
        }

        const scrim = wctx.createLinearGradient(0, 0, MONITOR_VIRTUAL_W * 0.42, 0);
        scrim.addColorStop(0, 'rgba(18, 13, 28, 0.28)');
        scrim.addColorStop(1, 'rgba(18, 13, 28, 0)');
        wctx.fillStyle = scrim;
        wctx.fillRect(0, 0, MONITOR_VIRTUAL_W, h);
      }
    }
    if (wallpaperCache) {
      mctx.drawImage(wallpaperCache, 0, 0, MONITOR_VIRTUAL_W, h);
    } else {
      fillPoly([[0, 0], [1024, 0], [1024, h], [0, h]], '#1d172e');
    }
  }

  function drawTaskbar() {
    const tbY = DESKTOP_WORKAREA_H;

    // Flat dark Linux bottom panel
    mctx.fillStyle = '#11141a';
    mctx.fillRect(0, tbY, MONITOR_VIRTUAL_W, MONITOR_TASKBAR_H);
    mctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    mctx.fillRect(0, tbY, MONITOR_VIRTUAL_W, 1);

    // ONLY draw items in the taskbar for apps that are currently open (aligned at x = 14)
    if (desktopState.openApps.length > 0) {
      let bx = 14;
      const bw = 132;
      for (const openId of desktopState.openApps) {
        const app = DESKTOP_APPS.find((a) => a.id === openId);
        if (!app) continue;
        const isFocused = desktopState.activeAppId === app.id && !desktopState.minimized;

        // Clean borderless taskbar tab (icon, title, and bottom focus indicator only)

        drawAppIconTile(
          mctx,
          bx + 20,
          tbY + 22,
          20,
          5,
          app.iconBg,
          app.accent,
          app.iconGlyph,
          iconImages.get(app.id),
        );

        mctx.font = `600 11px ${DESKTOP_FONT_STACK}`;
        mctx.fillStyle = isFocused ? '#ffffff' : '#d4d4d8';
        mctx.textAlign = 'left';
        mctx.textBaseline = 'middle';
        mctx.fillText(app.shortLabel, bx + 38, tbY + 22);

        roundRectPath(
          mctx,
          bx + bw * 0.5 - (isFocused ? 12 : 5),
          tbY + 34,
          isFocused ? 24 : 10,
          2,
          1,
        );
        mctx.fillStyle = isFocused ? '#38bdf8' : '#a1a1aa';
        mctx.fill();

        bx += bw + 6;
      }
    }

    // Right system tray date & clock
    mctx.font = `500 11px ${DESKTOP_FONT_STACK}`;
    mctx.fillStyle = '#d4d4d8';
    mctx.textAlign = 'right';
    mctx.textBaseline = 'middle';
    mctx.fillText(formatDesktopClock(new Date()), MONITOR_VIRTUAL_W - 14, tbY + 22);
    mctx.textAlign = 'left';
    mctx.textBaseline = 'alphabetic';
  }

  function drawOffScreen() {
    // Sleek matte powered-off dark obsidian panel with subtle glass sheen & warm standby LED
    const bg = mctx.createRadialGradient(
      MONITOR_VIRTUAL_W * 0.5,
      MONITOR_VIRTUAL_H * 0.46,
      40,
      MONITOR_VIRTUAL_W * 0.5,
      MONITOR_VIRTUAL_H * 0.5,
      MONITOR_VIRTUAL_W * 0.72,
    );
    bg.addColorStop(0, '#13141c');
    bg.addColorStop(1, '#090a0f');
    mctx.fillStyle = bg;
    mctx.fillRect(0, 0, MONITOR_VIRTUAL_W, MONITOR_VIRTUAL_H);

    // Whisper-subtle diagonal screen glass reflection
    const sheen = mctx.createLinearGradient(0, 0, MONITOR_VIRTUAL_W * 0.75, MONITOR_VIRTUAL_H * 0.85);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.032)');
    sheen.addColorStop(0.45, 'rgba(255, 255, 255, 0.008)');
    sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
    mctx.fillStyle = sheen;
    mctx.fillRect(0, 0, MONITOR_VIRTUAL_W, MONITOR_VIRTUAL_H);

    // Tiny amber-rose standby power indicator dot in bottom-right corner
    const ledX = MONITOR_VIRTUAL_W - 22;
    const ledY = MONITOR_VIRTUAL_H - 18;
    const ledGlow = mctx.createRadialGradient(ledX, ledY, 0.5, ledX, ledY, 10);
    ledGlow.addColorStop(0, 'rgba(232, 146, 174, 0.55)');
    ledGlow.addColorStop(1, 'rgba(232, 146, 174, 0)');
    mctx.fillStyle = ledGlow;
    mctx.beginPath();
    mctx.arc(ledX, ledY, 10, 0, Math.PI * 2);
    mctx.fill();

    mctx.fillStyle = '#d98aa4';
    mctx.beginPath();
    mctx.arc(ledX, ledY, 2.4, 0, Math.PI * 2);
    mctx.fill();
  }

  function drawBootScreen(progress: number) {
    const p = Math.max(0, Math.min(1, progress));
    const cx = MONITOR_VIRTUAL_W * 0.5;
    const cy = MONITOR_VIRTUAL_H * 0.48;

    // 1. Standard matte black/slate OS boot backdrop
    mctx.fillStyle = '#05070b';
    mctx.fillRect(0, 0, MONITOR_VIRTUAL_W, MONITOR_VIRTUAL_H);

    // 2. Crisp fade-in of boot emblem + orbiting spinner dots
    const fadeIn = Math.min(1, Math.max(0, (p - 0.06) / 0.16));
    if (fadeIn > 0) {
      mctx.save();
      mctx.globalAlpha = fadeIn;

      // Minimal 4-pane OS emblem (no brand text)
      const tile = 15;
      const gap = 3;
      const logoSize = tile * 2 + gap;
      const lx = cx - logoSize * 0.5;
      const ly = cy - 52;
      mctx.fillStyle = '#38bdf8';
      roundRectPath(mctx, lx, ly, tile, tile, 1.5);
      mctx.fill();
      roundRectPath(mctx, lx + tile + gap, ly, tile, tile, 1.5);
      mctx.fill();
      roundRectPath(mctx, lx, ly + tile + gap, tile, tile, 1.5);
      mctx.fill();
      roundRectPath(mctx, lx + tile + gap, ly + tile + gap, tile, tile, 1.5);
      mctx.fill();

      // Windows/Linux-style orbiting circular dots spinner
      const spinCenterY = cy + 28;
      const orbitR = 14;
      const dotCount = 5;
      const baseCycle = p * 2.25;
      for (let i = 0; i < dotCount; i++) {
        const raw = baseCycle - i * 0.085;
        if (raw < 0) continue;
        const frac = raw - Math.floor(raw);
        const eased =
          frac < 0.5 ? 4 * frac * frac * frac : 1 - Math.pow(-2 * frac + 2, 3) / 2;
        const angle = -Math.PI * 0.5 + (0.28 * frac + 0.72 * eased) * Math.PI * 2;
        const dx = cx + Math.cos(angle) * orbitR;
        const dy = spinCenterY + Math.sin(angle) * orbitR;
        const dotAlpha = 0.95 - i * 0.12;
        mctx.fillStyle = `rgba(244, 244, 245, ${dotAlpha.toFixed(2)})`;
        mctx.beginPath();
        mctx.arc(dx, dy, 2.4, 0, Math.PI * 2);
        mctx.fill();
      }

      if (p >= 0.72) {
        const welcomeAlpha = Math.min(1, (p - 0.72) / 0.14);
        mctx.save();
        mctx.globalAlpha = fadeIn * welcomeAlpha;
        mctx.textAlign = 'center';
        mctx.textBaseline = 'middle';
        mctx.fillStyle = '#a1a1aa';
        mctx.font = `500 12px ${DESKTOP_FONT_STACK}`;
        mctx.fillText('Welcome', cx, spinCenterY + 34);
        mctx.restore();
      }

      mctx.restore();
    }
  }

  function drawMonitorOS() {
    mctx.save();
    mctx.setTransform(DPR_SCALE, 0, 0, DPR_SCALE, 0, 0);

    if (powerState === 'off') {
      drawOffScreen();
      mctx.restore();
      monTex.needsUpdate = true;
      return;
    }

    if (powerState === 'booting' && bootStartedAtMs !== null) {
      const p = Math.min(1, Math.max(0, (performance.now() - bootStartedAtMs) / MONITOR_BOOT_DURATION_MS));
      if (p < 0.86) {
        drawBootScreen(p);
        mctx.restore();
        monTex.needsUpdate = true;
        return;
      }
      // Crossfade final 14% directly into desktop so handoff to DesktopMonitorOverlay is seamless
      drawDesktopLayer();
      const curtainAlpha = 1 - (p - 0.86) / 0.14;
      if (curtainAlpha > 0.01) {
        mctx.save();
        mctx.globalAlpha = curtainAlpha;
        drawBootScreen(1);
        mctx.restore();
      }
      mctx.restore();
      monTex.needsUpdate = true;
      return;
    }

    drawDesktopLayer();
    mctx.restore();
    monTex.needsUpdate = true;
  }

  function drawDesktopLayer() {
    // 1. Minimalist twilight plum-lavender desktop wallpaper (exact 1024x576 above taskbar)
    drawDesktopWallpaper();

    // 2. Application Icons on desktop
    for (let i = 0; i < DESKTOP_APPS.length; i++) {
      const app = DESKTOP_APPS[i];
      const r = getIconRect(app.id);
      const isHov = hoverIdx === i;

      if (isHov) {
        roundRectPath(mctx, r.x, r.y, r.w, r.h, 10);
        mctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
        mctx.fill();
        mctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
        mctx.lineWidth = 1;
        mctx.stroke();
      }

      drawAppIconTile(
        mctx,
        r.x + r.w * 0.5,
        r.y + 34,
        50,
        12,
        app.iconBg,
        app.accent,
        app.iconGlyph,
        iconImages.get(app.id),
      );

      mctx.save();
      mctx.font = `600 12px ${DESKTOP_FONT_STACK}`;
      mctx.textAlign = 'center';
      mctx.textBaseline = 'top';
      mctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      mctx.shadowBlur = 3;
      mctx.shadowOffsetY = 1;
      mctx.fillStyle = '#f4f4f5';
      mctx.fillText(app.shortLabel, r.x + r.w * 0.5, r.y + 67);
      mctx.restore();
    }

    // 2b. Bottom-right 3D Speaker Music Player Widget mirror (1:1 visual parity with DesktopMusicWidget)
    {
      const snap = bedroomAudio.getMusicSnapshot();
      const formatWidgetTime = (sec: number): string => {
        if (!Number.isFinite(sec) || sec <= 0) return '0:00';
        const total = Math.floor(sec);
        const mins = Math.floor(total / 60);
        const rem = total % 60;
        return `${mins}:${String(rem).padStart(2, '0')}`;
      };

      const ww = 248;
      const wh = 178;
      const wx = MONITOR_VIRTUAL_W - ww - 24;
      const wy = DESKTOP_WORKAREA_H - wh - 18;
      const padX = wx + 14;
      const innerW = ww - 28;

      mctx.save();
      roundRectPath(mctx, wx, wy, ww, wh, 12);
      mctx.fillStyle = 'rgba(20, 24, 33, 0.92)';
      mctx.fill();
      mctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      mctx.lineWidth = 1;
      mctx.stroke();

      // Header: vinyl emblem (40x40) + title/mood + 3 EQ bars
      const vx = padX + 20;
      const vy = wy + 32;
      mctx.beginPath();
      mctx.arc(vx, vy, 20, 0, Math.PI * 2);
      mctx.fillStyle = '#0e1118';
      mctx.fill();
      mctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
      mctx.lineWidth = 1;
      mctx.stroke();

      mctx.beginPath();
      mctx.arc(vx, vy, 14.5, 0, Math.PI * 2);
      mctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
      mctx.stroke();

      mctx.beginPath();
      mctx.arc(vx, vy, 10.5, 0, Math.PI * 2);
      mctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      mctx.stroke();

      mctx.beginPath();
      mctx.arc(vx, vy, 7, 0, Math.PI * 2);
      mctx.fillStyle = '#c97b96';
      mctx.fill();

      mctx.beginPath();
      mctx.arc(vx, vy, 2, 0, Math.PI * 2);
      mctx.fillStyle = '#141821';
      mctx.fill();

      // Title & mood · track/total
      mctx.fillStyle = '#f4f4f5';
      mctx.font = `600 12.5px ${DESKTOP_FONT_STACK}`;
      mctx.textAlign = 'left';
      mctx.textBaseline = 'top';
      const titleText =
        snap.track.title.length > 20 ? `${snap.track.title.slice(0, 19)}…` : snap.track.title;
      mctx.fillText(titleText, padX + 52, wy + 16);

      mctx.fillStyle = '#a1a1aa';
      mctx.font = `500 10.5px ${DESKTOP_FONT_STACK}`;
      mctx.fillText(
        `${snap.track.mood} · ${snap.trackIndex + 1}/${snap.trackCount}`,
        padX + 52,
        wy + 34,
      );

      // 3-bar level indicator
      const eqX = wx + ww - 28;
      const eqBottom = wy + 40;
      const eqHeights = snap.isPlaying ? [12, 16, 10] : [4, 6, 4];
      mctx.fillStyle = snap.isPlaying ? 'rgba(226, 154, 181, 0.9)' : 'rgba(226, 154, 181, 0.36)';
      for (let b = 0; b < 3; b++) {
        roundRectPath(mctx, eqX + b * 5.2, eqBottom - eqHeights[b], 2.5, eqHeights[b], 1.2);
        mctx.fill();
      }

      // Seek bar + timestamps
      const barY = wy + 68;
      const ratio =
        snap.duration > 0 ? Math.min(1, Math.max(0, snap.currentTime / snap.duration)) : 0;
      roundRectPath(mctx, padX, barY, innerW, 3, 1.5);
      mctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      mctx.fill();
      if (ratio > 0.005) {
        roundRectPath(mctx, padX, barY, Math.max(4, innerW * ratio), 3, 1.5);
        mctx.fillStyle = '#e29ab5';
        mctx.fill();
      }

      mctx.font = '500 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      mctx.fillStyle = '#a1a1aa';
      mctx.textAlign = 'left';
      mctx.fillText(formatWidgetTime(snap.currentTime), padX, wy + 76);
      mctx.textAlign = 'right';
      mctx.fillText(
        snap.duration > 0 ? formatWidgetTime(snap.duration) : '--:--',
        padX + innerW,
        wy + 76,
      );
      mctx.textAlign = 'left';

      // Transport controls: Shuffle · Prev · Play/Pause · Next  |  Mute + Volume slider
      const ctrlY = wy + 111;

      // Shuffle button (highlighted pill when shuffled)
      const shufCx = padX + 14;
      if (snap.isShuffled) {
        roundRectPath(mctx, shufCx - 14, ctrlY - 14, 28, 28, 6);
        mctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
        mctx.fill();
      }
      mctx.strokeStyle = snap.isShuffled ? '#e29ab5' : '#a1a1aa';
      mctx.lineWidth = 1.4;
      mctx.lineCap = 'round';
      mctx.lineJoin = 'round';
      mctx.beginPath();
      mctx.moveTo(shufCx - 5, ctrlY - 3.5);
      mctx.lineTo(shufCx + 5, ctrlY + 3.5);
      mctx.moveTo(shufCx - 5, ctrlY + 3.5);
      mctx.lineTo(shufCx + 5, ctrlY - 3.5);
      mctx.moveTo(shufCx + 2.5, ctrlY - 3.5);
      mctx.lineTo(shufCx + 5.5, ctrlY - 3.5);
      mctx.lineTo(shufCx + 5.5, ctrlY - 0.5);
      mctx.moveTo(shufCx + 2.5, ctrlY + 3.5);
      mctx.lineTo(shufCx + 5.5, ctrlY + 3.5);
      mctx.lineTo(shufCx + 5.5, ctrlY + 0.5);
      mctx.stroke();

      // Previous track (SkipBack)
      const prevCx = padX + 43;
      mctx.fillStyle = '#d4d4d8';
      mctx.fillRect(prevCx - 5, ctrlY - 4.5, 1.8, 9);
      mctx.beginPath();
      mctx.moveTo(prevCx + 4.5, ctrlY - 4.5);
      mctx.lineTo(prevCx - 2, ctrlY);
      mctx.lineTo(prevCx + 4.5, ctrlY + 4.5);
      mctx.closePath();
      mctx.fill();

      // Play / Pause circle
      const playCx = padX + 74;
      mctx.beginPath();
      mctx.arc(playCx, ctrlY, 15.5, 0, Math.PI * 2);
      mctx.fillStyle = '#f4f4f5';
      mctx.fill();
      mctx.fillStyle = '#11141a';
      if (snap.isPlaying) {
        mctx.fillRect(playCx - 4, ctrlY - 5, 2.8, 10);
        mctx.fillRect(playCx + 1.2, ctrlY - 5, 2.8, 10);
      } else {
        mctx.beginPath();
        mctx.moveTo(playCx - 3.5, ctrlY - 5.5);
        mctx.lineTo(playCx + 5.5, ctrlY);
        mctx.lineTo(playCx - 3.5, ctrlY + 5.5);
        mctx.closePath();
        mctx.fill();
      }

      // Next track (SkipForward)
      const nextCx = padX + 105;
      mctx.fillStyle = '#d4d4d8';
      mctx.beginPath();
      mctx.moveTo(nextCx - 4.5, ctrlY - 4.5);
      mctx.lineTo(nextCx + 2, ctrlY);
      mctx.lineTo(nextCx - 4.5, ctrlY + 4.5);
      mctx.closePath();
      mctx.fill();
      mctx.fillRect(nextCx + 3.2, ctrlY - 4.5, 1.8, 9);

      // Volume speaker icon + 58px slider
      const spkX = padX + 140;
      mctx.fillStyle = '#a1a1aa';
      mctx.beginPath();
      mctx.moveTo(spkX, ctrlY - 2);
      mctx.lineTo(spkX + 3, ctrlY - 2);
      mctx.lineTo(spkX + 6.5, ctrlY - 5);
      mctx.lineTo(spkX + 6.5, ctrlY + 5);
      mctx.lineTo(spkX + 3, ctrlY + 2);
      mctx.lineTo(spkX, ctrlY + 2);
      mctx.closePath();
      mctx.fill();
      mctx.strokeStyle = '#a1a1aa';
      mctx.lineWidth = 1.3;
      if (snap.isMuted || snap.volume <= 0.01) {
        mctx.beginPath();
        mctx.moveTo(spkX + 8.5, ctrlY - 2.5);
        mctx.lineTo(spkX + 12, ctrlY + 2.5);
        mctx.moveTo(spkX + 12, ctrlY - 2.5);
        mctx.lineTo(spkX + 8.5, ctrlY + 2.5);
        mctx.stroke();
      } else {
        mctx.beginPath();
        mctx.arc(spkX + 7.2, ctrlY, 3.2, -0.75, 0.75);
        mctx.stroke();
      }

      const vxBar = padX + innerW - 58;
      const volRatio = snap.isMuted ? 0 : snap.volume;
      roundRectPath(mctx, vxBar, ctrlY - 1.5, 58, 3, 1.5);
      mctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      mctx.fill();
      if (volRatio > 0.01) {
        roundRectPath(mctx, vxBar, ctrlY - 1.5, Math.max(3, 58 * volRatio), 3, 1.5);
        mctx.fillStyle = '#e4e4e7';
        mctx.fill();
      }

      // Footer hairline + 3D Desk Speaker label + Tracks pill
      const footLineY = wy + 138;
      mctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
      mctx.fillRect(padX, footLineY, innerW, 1);

      // Tiny speaker icon (no label text)
      const footY = wy + 148;
      mctx.strokeStyle = 'rgba(226, 154, 181, 0.9)';
      mctx.lineWidth = 1.25;
      roundRectPath(mctx, padX + 1, footY, 9, 11.5, 2);
      mctx.stroke();
      mctx.beginPath();
      mctx.arc(padX + 5.5, footY + 7.2, 2.1, 0, Math.PI * 2);
      mctx.stroke();

      // Right "Tracks" button with list icon
      const trkX = padX + innerW;
      mctx.textAlign = 'right';
      mctx.fillStyle = '#a1a1aa';
      mctx.fillText('Tracks', trkX - 4, footY + 0.5);
      mctx.fillRect(trkX - 50, footY + 2, 7.5, 1.3);
      mctx.fillRect(trkX - 50, footY + 5.2, 7.5, 1.3);
      mctx.fillRect(trkX - 50, footY + 8.4, 5.2, 1.3);
      mctx.textAlign = 'left';
      mctx.restore();
    }

    // 3. If an application is open and not minimized, render its window frame at synced pos/size
    if (desktopState.activeAppId && !desktopState.minimized) {
      const activeMeta = DESKTOP_APPS.find((a) => a.id === desktopState.activeAppId);
      if (activeMeta) {
        const wx = desktopState.maximized ? 0 : desktopState.winPos.x;
        const wy = desktopState.maximized ? 0 : desktopState.winPos.y;
        const ww = desktopState.maximized ? MONITOR_VIRTUAL_W : DEFAULT_WIN_SIZE.w;
        const wh = desktopState.maximized ? DESKTOP_WORKAREA_H : DEFAULT_WIN_SIZE.h;
        const radius = desktopState.maximized ? 0 : 8;

        roundRectPath(mctx, wx, wy, ww, wh, radius);
        mctx.fillStyle = '#14171f';
        mctx.fill();
        if (!desktopState.maximized) {
          mctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
          mctx.lineWidth = 1;
          mctx.stroke();
        }

        // Titlebar
        mctx.save();
        roundRectPath(mctx, wx, wy, ww, 32, radius);
        mctx.clip();
        mctx.fillStyle = '#1b1f2a';
        mctx.fillRect(wx, wy, ww, 32);
        mctx.restore();
        mctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
        mctx.fillRect(wx, wy + 31, ww, 1);

        drawAppIconTile(
          mctx,
          wx + 20,
          wy + 16,
          16,
          4,
          activeMeta.iconBg,
          activeMeta.accent,
          activeMeta.iconGlyph,
          iconImages.get(activeMeta.id),
        );

        mctx.font = `600 11px ${DESKTOP_FONT_STACK}`;
        mctx.fillStyle = '#e4e4e7';
        mctx.textAlign = 'left';
        mctx.textBaseline = 'middle';
        mctx.fillText(activeMeta.name, wx + 36, wy + 16);

        drawAppIconTile(
          mctx,
          wx + ww * 0.5,
          wy + wh * 0.45,
          64,
          16,
          activeMeta.iconBg,
          activeMeta.accent,
          activeMeta.iconGlyph,
          iconImages.get(activeMeta.id),
        );
        mctx.textAlign = 'center';
        mctx.font = `700 18px ${DESKTOP_FONT_STACK}`;
        mctx.fillStyle = '#ffffff';
        mctx.fillText(activeMeta.name, wx + ww * 0.5, wy + wh * 0.45 + 54);
        mctx.font = `500 12px ${DESKTOP_FONT_STACK}`;
        mctx.fillStyle = '#9ca3af';
        mctx.fillText(`${activeMeta.category} — Running`, wx + ww * 0.5, wy + wh * 0.45 + 74);
        mctx.textAlign = 'left';
        mctx.textBaseline = 'alphabetic';
      }
    }

    // 4. Bottom Taskbar
    drawTaskbar();
  }

  for (const app of DESKTOP_APPS) {
    const img = new Image();
    img.onload = () => drawMonitorOS();
    img.src = app.iconSrc;
    iconImages.set(app.id, img);
  }

  let lastMusicCanvasKey = '';
  const unsubscribeMusic = bedroomAudio.subscribeMusic(() => {
    const s = bedroomAudio.getMusicSnapshot();
    const progBucket = s.duration > 0 ? Math.floor((s.currentTime / s.duration) * 48) : 0;
    const key = `${s.track.id}:${s.isPlaying ? 1 : 0}:${s.isShuffled ? 1 : 0}:${s.isMuted ? 1 : 0}:${Math.round(s.volume * 20)}:${Math.round(s.duration)}:${progBucket}`;
    if (key !== lastMusicCanvasKey) {
      lastMusicCanvasKey = key;
      drawMonitorOS();
    }
  });

  drawMonitorOS();

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();

  function raycastScreenUV(clientX: number, clientY: number): THREE.Vector2 | null {
    const rect = domElement.getBoundingClientRect();
    const w = rect.width || domElement.clientWidth || window.innerWidth || 1;
    const h = rect.height || domElement.clientHeight || window.innerHeight || 1;
    pointer.x = ((clientX - rect.left) / w) * 2 - 1;
    pointer.y = -((clientY - rect.top) / h) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObject(monMesh, false);
    if (hits.length === 0 || !hits[0].uv) return null;
    return hits[0].uv;
  }

  function hitMonitorIcon(clientX: number, clientY: number): number {
    const uv = raycastScreenUV(clientX, clientY);
    if (!uv) return -1;
    const cx = uv.x * MONITOR_VIRTUAL_W;
    const cy = (1.0 - uv.y) * MONITOR_VIRTUAL_H;

    for (let i = 0; i < DESKTOP_APPS.length; i++) {
      const r = getIconRect(DESKTOP_APPS[i].id);
      if (cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h) {
        return i;
      }
    }
    return -1;
  }

  let lastBootDrawMs = 0;
  let lastClockCheckSec = -1;

  return {
    worksCamPos,
    worksCamTarget,
    mobileWorksCamPos,
    mobileWorksCamTarget,
    update(nowSec: number, overlayOccluded = false) {
      if (powerState === 'booting' && bootStartedAtMs !== null) {
        const nowMs = performance.now();
        const elapsed = nowMs - bootStartedAtMs;
        const t = Math.min(1, Math.max(0, elapsed / MONITOR_BOOT_DURATION_MS));
        monitorLight.intensity = FULL_MONITOR_LIGHT * Math.min(1, t * 2.2);
        if (elapsed >= MONITOR_BOOT_DURATION_MS) {
          powerState = 'on';
          monitorLight.intensity = FULL_MONITOR_LIGHT;
          drawMonitorOS();
          onPowerChange?.('on', bootStartedAtMs);
        } else if (!overlayOccluded && nowMs - lastBootDrawMs >= 32) {
          lastBootDrawMs = nowMs;
          drawMonitorOS();
        }
        return;
      }
      if (powerState !== 'on') return;
      const wholeSec = Math.floor(nowSec);
      if (wholeSec === lastClockCheckSec) return;
      lastClockCheckSec = wholeSec;
      const now = new Date();
      const key = `${now.getHours()}:${now.getMinutes()}`;
      if (key !== lastMinuteKey) {
        lastMinuteKey = key;
        drawMonitorOS();
      }
    },
    powerOn() {
      if (powerState !== 'off') return;
      powerState = 'booting';
      bootStartedAtMs = performance.now();
      monitorLight.intensity = FULL_MONITOR_LIGHT * 0.2;
      drawMonitorOS();
      onPowerChange?.('booting', bootStartedAtMs);
    },
    getPowerState() {
      return powerState;
    },
    setActiveApp(appId: DesktopAppId | null) {
      if (desktopState.activeAppId !== appId) {
        desktopState = {
          ...desktopState,
          activeAppId: appId,
          openApps:
            appId && !desktopState.openApps.includes(appId)
              ? [...desktopState.openApps, appId]
              : desktopState.openApps,
          minimized: appId ? false : desktopState.minimized,
        };
        drawMonitorOS();
      }
    },
    syncDesktopState(nextState: DesktopSyncedState) {
      const sameCore =
        desktopState.activeAppId === nextState.activeAppId &&
        desktopState.minimized === nextState.minimized &&
        desktopState.maximized === nextState.maximized &&
        desktopState.winPos.x === nextState.winPos.x &&
        desktopState.winPos.y === nextState.winPos.y &&
        desktopState.openApps.length === nextState.openApps.length &&
        desktopState.openApps.every((id, idx) => id === nextState.openApps[idx]);

      let sameIcons = sameCore;
      if (sameIcons) {
        for (const app of DESKTOP_APPS) {
          const a = desktopState.iconPositions[app.id];
          const b = nextState.iconPositions[app.id];
          if (!a || !b || a.x !== b.x || a.y !== b.y) {
            sameIcons = false;
            break;
          }
        }
      }
      if (sameIcons) return;

      desktopState = {
        activeAppId: nextState.activeAppId,
        openApps: [...nextState.openApps],
        minimized: nextState.minimized,
        maximized: nextState.maximized,
        winPos: { ...nextState.winPos },
        iconPositions: { ...nextState.iconPositions },
      };
      drawMonitorOS();
    },
    getViewportRect(): MonitorViewportRect | null {
      camera.updateMatrixWorld();
      const w = domElement.clientWidth || window.innerWidth || 1;
      const h = domElement.clientHeight || window.innerHeight || 1;

      const corners = [cornerTL, cornerTR, cornerBL, cornerBR];
      for (let i = 0; i < 4; i++) {
        projTmp[i].copy(corners[i]).project(camera);
        if (projTmp[i].z < -1 || projTmp[i].z > 1) return null;
      }

      const toPxX = (ndcX: number) => (ndcX * 0.5 + 0.5) * w;
      const toPxY = (ndcY: number) => (-ndcY * 0.5 + 0.5) * h;

      const tlX = toPxX(projTmp[0].x);
      const tlY = toPxY(projTmp[0].y);
      const trX = toPxX(projTmp[1].x);
      const trY = toPxY(projTmp[1].y);
      const blX = toPxX(projTmp[2].x);
      const blY = toPxY(projTmp[2].y);
      const brX = toPxX(projTmp[3].x);
      const brY = toPxY(projTmp[3].y);

      const left = Math.max(tlX, blX);
      const right = Math.min(trX, brX);
      const top = Math.max(tlY, trY);
      const bottom = Math.min(blY, brY);

      const width = right - left;
      const height = bottom - top;
      if (width < 40 || height < 30) return null;

      return { left, top, width, height };
    },
    hitScreen(clientX: number, clientY: number): boolean {
      return raycastScreenUV(clientX, clientY) !== null;
    },
    clearHover() {
      if (hoverIdx !== -1) {
        hoverIdx = -1;
        drawMonitorOS();
      }
    },
    handlePointerUp(clientX: number, clientY: number): boolean {
      if (powerState !== 'on') return false;
      const idx = hitMonitorIcon(clientX, clientY);
      if (idx < 0) return false;
      const app = DESKTOP_APPS[idx];
      if (app && onOpenApp) {
        onOpenApp(app.id);
      }
      return true;
    },
    handlePointerMove(clientX: number, clientY: number): boolean {
      if (powerState !== 'on') {
        if (hoverIdx !== -1) {
          hoverIdx = -1;
          drawMonitorOS();
        }
        return false;
      }
      const idx = hitMonitorIcon(clientX, clientY);
      if (idx !== hoverIdx) {
        hoverIdx = idx;
        drawMonitorOS();
      }
      return idx >= 0;
    },
    dispose() {
      unsubscribeMusic();
      wallpaperImg.onload = null;
      wallpaperCache = null;
      monGeo.dispose();
      monMat.dispose();
      monTex.dispose();
      roomRoot.remove(monMesh);
      roomRoot.remove(monitorLight);
    },
  };
}
