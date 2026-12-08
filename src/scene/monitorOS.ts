import * as THREE from 'three';
import { linearHex } from './colorUtils';
import type {
  DesktopSyncedState,
  MeshNormalEntry,
  MonitorPowerState,
  MonitorViewportRect,
} from '../types/scene';
import { DESKTOP_APPS, type DesktopAppId } from '../components/desktop/types';
import {
  getGithubContributionsSnapshot,
  GITHUB_LEVEL_COLORS,
  subscribeGithubContributions,
} from '../components/desktop/githubContributionsData';
import { bedroomAudio } from './bedroomAudio';
import {
  createInitialDesktopSyncedState,
  DESKTOP_FONT_STACK,
  DESKTOP_WALLPAPER_URL,
  DESKTOP_WORKAREA_H,
  formatDesktopClock,
  GITHUB_WIDGET_RECT,
  MONITOR_BOOT_DURATION_MS,
  MONITOR_TASKBAR_H,
  MONITOR_VIRTUAL_H,
  MONITOR_VIRTUAL_W,
  MUSIC_WIDGET_RECT,
  DEFAULT_WIN_SIZE,
} from './desktopLayout';

export { MONITOR_TASKBAR_H, MONITOR_VIRTUAL_H, MONITOR_VIRTUAL_W };

export interface MonitorOSController {
  worksCamPos: THREE.Vector3;
  worksCamTarget: THREE.Vector3;
  mobileWorksCamPos: THREE.Vector3;
  mobileWorksCamTarget: THREE.Vector3;
  update: (
    nowSec: number,
    overlayOccluded?: boolean,
    isCameraFlying?: boolean,
    isMirrorPotentiallyVisible?: boolean,
  ) => boolean;
  powerOn: () => void;
  warmIcons: () => void;
  getPowerState: () => MonitorPowerState;
  setActiveApp: (appId: DesktopAppId | null) => void;
  syncDesktopState: (state: DesktopSyncedState) => boolean;
  getViewportRect: (viewportW?: number, viewportH?: number) => MonitorViewportRect | null;
  hitScreen: (clientX: number, clientY: number) => boolean;
  clearHover: () => void;
  handlePointerUp: (clientX: number, clientY: number) => boolean;
  handlePointerMove: (clientX: number, clientY: number) => boolean;
  inspectPointerUp: (clientX: number, clientY: number) => { hitScreen: boolean; handledIcon: boolean };
  inspectPointerMove: (clientX: number, clientY: number) => { hitScreen: boolean; hitIcon: boolean };
  dispose: () => void;
}

interface MonitorOSOptions {
  roomRoot: THREE.Object3D;
  camera: THREE.PerspectiveCamera;
  domElement: HTMLCanvasElement;
  maxAniso: number;
  monitorTransform?: THREE.Matrix4;
  normalMatFront?: THREE.Material;
  meshEntries?: MeshNormalEntry[];
  shouldPauseWarmup?: () => boolean;
  getViewportSize?: () => { left?: number; top?: number; width: number; height: number };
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
  const {
    roomRoot,
    camera,
    domElement,
    maxAniso,
    monitorTransform,
    normalMatFront,
    meshEntries,
    shouldPauseWarmup,
    getViewportSize,
    onOpenApp,
    onPowerChange,
  } = opts;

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

  // Soft neutral monitor glow on desk & keyboard (starts at intensity 0 while PC is powered off on 1st visit;
  // kept visible=true at all times so NUM_POINT_LIGHTS stays constant and powering on never recompiles room shaders)
  const FULL_MONITOR_LIGHT = 0.045 * Math.PI;
  const monitorLight = new THREE.PointLight(linearHex(0xfff1e2), 0, 1.2, 1.0);
  monitorLight.position.copy(scrCenter).addScaledVector(scrNormal, 0.12);
  monitorLight.visible = true;
  monitorLight.updateMatrix();
  monitorLight.matrixAutoUpdate = false;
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
  const monNormalEntry: MeshNormalEntry | null =
    meshEntries && normalMatFront
      ? {
          mesh: monMesh,
          isArray: false,
          litMats: [monMat],
          normalMats: [normalMatFront],
        }
      : null;
  if (monNormalEntry && meshEntries) {
    meshEntries.push(monNormalEntry);
  }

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

  function fillPoly(
    targetCtx: CanvasRenderingContext2D,
    pts: Array<[number, number]>,
    color: string,
  ) {
    targetCtx.fillStyle = color;
    targetCtx.beginPath();
    targetCtx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      targetCtx.lineTo(pts[i][0], pts[i][1]);
    }
    targetCtx.closePath();
    targetCtx.fill();
  }

  let wallpaperCache: HTMLCanvasElement | null = null;
  let wallpaperWarmTimerId = 0;
  let desktopLayerCache: HTMLCanvasElement | null = null;
  let desktopLayerCtx: CanvasRenderingContext2D | null = null;
  let desktopBaseDirty = true;
  let desktopDynamicDirty = true;
  let musicWidgetDirty = true;
  let lastDrawnIsFullDesktop = false;
  let lastOverlayOccluded = false;
  let lastMirrorVisible = false;
  let pendingTexRedraw = false;

  const monWorldSphere = new THREE.Sphere(scrWorldCenter, Math.hypot(scrW, scrH) * 0.5 + 0.08);
  const _monFrustum = new THREE.Frustum();
  const _monProjScreen = new THREE.Matrix4();

  function isMonitorPotentiallyVisible(): boolean {
    if (lastOverlayOccluded) return false;
    if (lastMirrorVisible) return true;
    camera.updateMatrixWorld();
    _monProjScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _monFrustum.setFromProjectionMatrix(_monProjScreen);
    return _monFrustum.intersectsSphere(monWorldSphere);
  }

  function ensureWallpaperCache() {
    if (wallpaperCache) return;
    const h = MONITOR_VIRTUAL_H - MONITOR_TASKBAR_H;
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

  const cachedWallpaper = THREE.Cache.get(DESKTOP_WALLPAPER_URL) as HTMLImageElement | undefined;
  const wallpaperImg =
    cachedWallpaper && typeof cachedWallpaper.naturalWidth === 'number'
      ? cachedWallpaper
      : new Image();
  if (wallpaperImg !== cachedWallpaper) {
    wallpaperImg.decoding = 'async';
    wallpaperImg.onload = () => {
      wallpaperCache = null;
      desktopBaseDirty = true;
      ensureWallpaperCache();
      if (powerState !== 'off') drawMonitorOS();
    };
    wallpaperImg.src = DESKTOP_WALLPAPER_URL;
  } else {
    const scheduleWallpaperWarm = (delayMs: number) => {
      wallpaperWarmTimerId = window.setTimeout(() => {
        if (monitorDisposed) return;
        if (shouldPauseWarmup?.()) {
          scheduleWallpaperWarm(240);
          return;
        }
        ensureWallpaperCache();
      }, delayMs);
    };
    scheduleWallpaperWarm(450);
  }

  function drawDesktopWallpaper(targetCtx: CanvasRenderingContext2D) {
    // Minimalistic twilight plum-lavender atmospheric wallpaper cached at 2x Retina
    const h = MONITOR_VIRTUAL_H - MONITOR_TASKBAR_H;
    ensureWallpaperCache();
    if (wallpaperCache) {
      targetCtx.drawImage(wallpaperCache, 0, 0, MONITOR_VIRTUAL_W, h);
    } else {
      fillPoly(targetCtx, [[0, 0], [1024, 0], [1024, h], [0, h]], '#1d172e');
    }
  }

  function drawTaskbar(targetCtx: CanvasRenderingContext2D) {
    const tbY = DESKTOP_WORKAREA_H;

    // Flat dark Linux bottom panel
    targetCtx.fillStyle = '#11141a';
    targetCtx.fillRect(0, tbY, MONITOR_VIRTUAL_W, MONITOR_TASKBAR_H);
    targetCtx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    targetCtx.fillRect(0, tbY, MONITOR_VIRTUAL_W, 1);

    // ONLY draw items in the taskbar for apps that are currently open (aligned at x = 14)
    if (desktopState.openApps.length > 0) {
      let bx = 14;
      const bw = 132;
      for (const openId of desktopState.openApps) {
        const app = DESKTOP_APPS.find((a) => a.id === openId);
        if (!app) continue;
        const isFocused = desktopState.activeAppId === app.id && !desktopState.minimized;

        drawAppIconTile(
          targetCtx,
          bx + 20,
          tbY + 22,
          20,
          5,
          app.iconBg,
          app.accent,
          app.iconGlyph,
          iconImages.get(app.id),
        );

        targetCtx.font = `600 11px ${DESKTOP_FONT_STACK}`;
        targetCtx.fillStyle = isFocused ? '#ffffff' : '#d4d4d8';
        targetCtx.textAlign = 'left';
        targetCtx.textBaseline = 'middle';
        targetCtx.fillText(app.shortLabel, bx + 38, tbY + 22);

        roundRectPath(
          targetCtx,
          bx + bw * 0.5 - (isFocused ? 12 : 5),
          tbY + 34,
          isFocused ? 24 : 10,
          2,
          1,
        );
        targetCtx.fillStyle = isFocused ? '#38bdf8' : '#a1a1aa';
        targetCtx.fill();

        bx += bw + 6;
      }
    }

    // Right system tray date & clock
    targetCtx.font = `500 11px ${DESKTOP_FONT_STACK}`;
    targetCtx.fillStyle = '#d4d4d8';
    targetCtx.textAlign = 'right';
    targetCtx.textBaseline = 'middle';
    targetCtx.fillText(formatDesktopClock(new Date()), MONITOR_VIRTUAL_W - 14, tbY + 22);
    targetCtx.textAlign = 'left';
    targetCtx.textBaseline = 'alphabetic';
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

      // Minimal 4-quadrant diamond OS emblem with centered cross cutout (matches DesktopMonitorOverlay)
      const emblemCy = cy - 36;
      const rOuter = 21;
      const halfGap = 1.85;
      const reach = rOuter - halfGap;
      fillPoly(
        mctx,
        [
          [cx - halfGap, emblemCy - halfGap],
          [cx - reach, emblemCy - halfGap],
          [cx - halfGap, emblemCy - reach],
        ],
        '#38bdf8',
      );
      fillPoly(
        mctx,
        [
          [cx + halfGap, emblemCy - halfGap],
          [cx + halfGap, emblemCy - reach],
          [cx + reach, emblemCy - halfGap],
        ],
        '#38bdf8',
      );
      fillPoly(
        mctx,
        [
          [cx - halfGap, emblemCy + halfGap],
          [cx - halfGap, emblemCy + reach],
          [cx - reach, emblemCy + halfGap],
        ],
        '#38bdf8',
      );
      fillPoly(
        mctx,
        [
          [cx + halfGap, emblemCy + halfGap],
          [cx + reach, emblemCy + halfGap],
          [cx + halfGap, emblemCy + reach],
        ],
        '#38bdf8',
      );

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

  function rebuildDesktopBaseCache() {
    if (!desktopLayerCache) {
      desktopLayerCache = document.createElement('canvas');
      desktopLayerCache.width = MONITOR_VIRTUAL_W * DPR_SCALE;
      desktopLayerCache.height = MONITOR_VIRTUAL_H * DPR_SCALE;
      desktopLayerCtx = desktopLayerCache.getContext('2d');
    }
    const dctx = desktopLayerCtx;
    if (!dctx) return;

    dctx.save();
    dctx.setTransform(DPR_SCALE, 0, 0, DPR_SCALE, 0, 0);

    // 1. Minimalist twilight plum-lavender desktop wallpaper (exact 1024x576 above taskbar)
    drawDesktopWallpaper(dctx);

    // 2. Application Icons on desktop
    for (let i = 0; i < DESKTOP_APPS.length; i++) {
      const app = DESKTOP_APPS[i];
      const r = getIconRect(app.id);
      const isHov = hoverIdx === i;

      if (isHov) {
        roundRectPath(dctx, r.x, r.y, r.w, r.h, 10);
        dctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
        dctx.fill();
        dctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
        dctx.lineWidth = 1;
        dctx.stroke();
      }

      drawAppIconTile(
        dctx,
        r.x + r.w * 0.5,
        r.y + 34,
        50,
        12,
        app.iconBg,
        app.accent,
        app.iconGlyph,
        iconImages.get(app.id),
      );

      // Zero-blur crisp drop shadow text (avoids expensive Canvas2D shadowBlur passes)
      dctx.font = `600 12px ${DESKTOP_FONT_STACK}`;
      dctx.textAlign = 'center';
      dctx.textBaseline = 'top';
      const labelX = r.x + r.w * 0.5;
      const labelY = r.y + 67;
      dctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
      dctx.fillText(app.shortLabel, labelX, labelY + 1.2);
      dctx.fillStyle = '#f4f4f5';
      dctx.fillText(app.shortLabel, labelX, labelY);
    }

    // 3. Bottom-left GitHub Contributions Widget cached into base layer
    drawGithubWidget(dctx);

    dctx.restore();
    desktopBaseDirty = false;
  }

  const MUSIC_WIDGET_W = MUSIC_WIDGET_RECT.w;
  const MUSIC_WIDGET_H = MUSIC_WIDGET_RECT.h;
  const MUSIC_WIDGET_X = MUSIC_WIDGET_RECT.x;
  const MUSIC_WIDGET_Y = MUSIC_WIDGET_RECT.y;

  const GITHUB_WIDGET_W = GITHUB_WIDGET_RECT.w;
  const GITHUB_WIDGET_H = GITHUB_WIDGET_RECT.h;
  const GITHUB_WIDGET_X = GITHUB_WIDGET_RECT.x;
  const GITHUB_WIDGET_Y = GITHUB_WIDGET_RECT.y;

  function drawGithubWidget(targetCtx: CanvasRenderingContext2D) {
    const ghSnap = getGithubContributionsSnapshot();
    const ww = GITHUB_WIDGET_W;
    const wh = GITHUB_WIDGET_H;
    const wx = GITHUB_WIDGET_X;
    const wy = GITHUB_WIDGET_Y;
    // Match HTML border (1px) + px-3.5 (14px) = 15px horizontal inset, border (1px) + py-2.5 (10px) = 11px top inset
    const padX = wx + 15;
    const innerW = ww - 30;
    const gridOriginX = padX + 24;

    targetCtx.save();
    roundRectPath(targetCtx, wx, wy, ww, wh, 12);
    targetCtx.fillStyle = 'rgba(20, 24, 33, 0.95)';
    targetCtx.fill();
    targetCtx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    targetCtx.lineWidth = 1;
    targetCtx.stroke();

    // Header (y: wy+11 .. wy+31, center wy+21): GitHub mark + @EN-rain · {totalLastYear} contributions + Profile button
    const gcx = padX + 8;
    const gcy = wy + 21;
    targetCtx.beginPath();
    targetCtx.arc(gcx, gcy, 7.2, 0, Math.PI * 2);
    targetCtx.fillStyle = '#f4f4f5';
    targetCtx.fill();
    targetCtx.fillStyle = '#141821';
    targetCtx.fillRect(gcx - 2.2, gcy + 2.5, 4.4, 4.8);

    const handleText = `@${ghSnap.username}`;
    targetCtx.fillStyle = '#f4f4f5';
    targetCtx.font = `600 11.5px ${DESKTOP_FONT_STACK}`;
    targetCtx.textAlign = 'left';
    targetCtx.textBaseline = 'middle';
    targetCtx.fillText(handleText, padX + 24, gcy);
    const handleW = targetCtx.measureText(handleText).width;

    const dotX = padX + 24 + handleW + 8;
    targetCtx.fillStyle = '#71717a';
    targetCtx.font = `500 10px ${DESKTOP_FONT_STACK}`;
    targetCtx.fillText('·', dotX, gcy);

    targetCtx.fillStyle = '#a1a1aa';
    targetCtx.font = `500 10.5px ${DESKTOP_FONT_STACK}`;
    targetCtx.fillText(
      `${ghSnap.totalLastYear} contributions in ${ghSnap.year} (Jan – Dec)`,
      dotX + 11,
      gcy,
    );

    const btnW = 54;
    const btnH = 20;
    const btnX = padX + innerW - btnW;
    const btnY = wy + 11;
    roundRectPath(targetCtx, btnX, btnY, btnW, btnH, 6);
    targetCtx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    targetCtx.fill();
    targetCtx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    targetCtx.stroke();
    targetCtx.fillStyle = '#e4e4e7';
    targetCtx.font = `500 9.5px ${DESKTOP_FONT_STACK}`;
    targetCtx.textAlign = 'center';
    targetCtx.textBaseline = 'middle';
    targetCtx.fillText('Profile', btnX + btnW * 0.5, btnY + btnH * 0.5);

    // All 12 Month ticks (Jan .. Dec) across 53 week columns (8px pitch: 6px cell + 2px gap)
    const tickY = wy + 39;
    targetCtx.fillStyle = '#a1a1aa';
    targetCtx.font = `500 9px ${DESKTOP_FONT_STACK}`;
    targetCtx.textAlign = 'left';
    targetCtx.textBaseline = 'top';
    for (const tick of ghSnap.monthTicks) {
      targetCtx.fillText(tick.label, gridOriginX + tick.weekIndex * 8, tickY);
    }

    // All 7 day-of-week labels (Sun .. Sat) + 53 weeks x 7 days (Jan to Dec) heatmap grid (6x6 cells, 2px gap)
    const gridTop = wy + 55;
    targetCtx.fillStyle = '#a1a1aa';
    targetCtx.font = `500 6.5px ${DESKTOP_FONT_STACK}`;
    targetCtx.textBaseline = 'middle';
    const weekDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
    for (let d = 0; d < weekDays.length; d++) {
      targetCtx.fillText(weekDays[d], padX, gridTop + d * 8 + 3);
    }
    targetCtx.textBaseline = 'top';

    for (let w = 0; w < ghSnap.weeks.length; w++) {
      const col = ghSnap.weeks[w];
      const cellX = gridOriginX + w * 8;
      for (let d = 0; d < col.length; d++) {
        const cell = col[d];
        const cellY = gridTop + d * 8;
        roundRectPath(targetCtx, cellX, cellY, 6, 6, 1.5);
        targetCtx.fillStyle = cell.inYear
          ? GITHUB_LEVEL_COLORS[cell.level]
          : 'rgba(255, 255, 255, 0.025)';
        targetCtx.fill();
      }
    }

    // Footer hairline + Jan-Dec active days / streak + Less..More legend
    const footLineY = wy + 117;
    targetCtx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    targetCtx.fillRect(padX, footLineY, innerW, 1);

    const footTextY = wy + 125;
    targetCtx.fillStyle = '#d4d4d8';
    targetCtx.font = `500 9.5px ${DESKTOP_FONT_STACK}`;
    targetCtx.textAlign = 'left';
    targetCtx.textBaseline = 'top';
    targetCtx.fillText(
      `Jan – Dec ${ghSnap.year} · ${ghSnap.activeDaysCount} active days · ${ghSnap.currentStreak}d streak`,
      padX,
      footTextY,
    );

    const rightEdge = padX + innerW;
    targetCtx.fillStyle = '#a1a1aa';
    targetCtx.font = `500 9px ${DESKTOP_FONT_STACK}`;
    targetCtx.textAlign = 'right';
    targetCtx.fillText('More', rightEdge, footTextY + 0.5);

    const sqStart = rightEdge - 26 - 5 * 8.5;
    for (let lvl = 0; lvl < GITHUB_LEVEL_COLORS.length; lvl++) {
      roundRectPath(targetCtx, sqStart + lvl * 8.5, footTextY + 1.5, 6, 6, 1.5);
      targetCtx.fillStyle = GITHUB_LEVEL_COLORS[lvl];
      targetCtx.fill();
    }
    targetCtx.fillStyle = '#a1a1aa';
    targetCtx.fillText('Less', sqStart - 4, footTextY + 0.5);
    targetCtx.textAlign = 'left';
    targetCtx.restore();
  }

  function drawMusicWidget(targetCtx: CanvasRenderingContext2D) {
    const snap = bedroomAudio.getMusicSnapshot();
    const formatWidgetTime = (sec: number): string => {
      if (!Number.isFinite(sec) || sec <= 0) return '0:00';
      const total = Math.floor(sec);
      const mins = Math.floor(total / 60);
      const rem = total % 60;
      return `${mins}:${String(rem).padStart(2, '0')}`;
    };

    const ww = MUSIC_WIDGET_W;
    const wh = MUSIC_WIDGET_H;
    const wx = MUSIC_WIDGET_X;
    const wy = MUSIC_WIDGET_Y;
    // Match HTML border (1px) + px-3.5 (14px) = 15px horizontal inset
    const padX = wx + 15;
    const innerW = ww - 30;

    targetCtx.save();
    roundRectPath(targetCtx, wx, wy, ww, wh, 12);
    targetCtx.fillStyle = 'rgba(20, 24, 33, 0.95)';
    targetCtx.fill();
    targetCtx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    targetCtx.lineWidth = 1;
    targetCtx.stroke();

    // Header: vinyl emblem (40x40) + title/mood + 3 EQ bars
    const vx = padX + 20;
    const vy = wy + 33;
    targetCtx.beginPath();
    targetCtx.arc(vx, vy, 20, 0, Math.PI * 2);
    targetCtx.fillStyle = '#0e1118';
    targetCtx.fill();
    targetCtx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
    targetCtx.lineWidth = 1;
    targetCtx.stroke();

    targetCtx.beginPath();
    targetCtx.arc(vx, vy, 14.5, 0, Math.PI * 2);
    targetCtx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    targetCtx.stroke();

    targetCtx.beginPath();
    targetCtx.arc(vx, vy, 10.5, 0, Math.PI * 2);
    targetCtx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    targetCtx.stroke();

    targetCtx.beginPath();
    targetCtx.arc(vx, vy, 7, 0, Math.PI * 2);
    targetCtx.fillStyle = '#c97b96';
    targetCtx.fill();

    targetCtx.beginPath();
    targetCtx.arc(vx, vy, 2, 0, Math.PI * 2);
    targetCtx.fillStyle = '#141821';
    targetCtx.fill();

    // Title & mood · track/total
    targetCtx.fillStyle = '#f4f4f5';
    targetCtx.font = `600 12.5px ${DESKTOP_FONT_STACK}`;
    targetCtx.textAlign = 'left';
    targetCtx.textBaseline = 'top';
    const titleText =
      snap.track.title.length > 20 ? `${snap.track.title.slice(0, 19)}…` : snap.track.title;
    targetCtx.fillText(titleText, padX + 52, wy + 17);

    targetCtx.fillStyle = '#a1a1aa';
    targetCtx.font = `500 10.5px ${DESKTOP_FONT_STACK}`;
    targetCtx.fillText(
      `${snap.track.mood} · ${snap.trackIndex + 1}/${snap.trackCount}`,
      padX + 52,
      wy + 35,
    );

    // 3-bar level indicator
    const eqX = wx + ww - 28;
    const eqBottom = wy + 41;
    const eqHeights = snap.isPlaying ? [12, 16, 10] : [4, 6, 4];
    targetCtx.fillStyle = snap.isPlaying ? 'rgba(226, 154, 181, 0.9)' : 'rgba(226, 154, 181, 0.36)';
    for (let b = 0; b < 3; b++) {
      roundRectPath(targetCtx, eqX + b * 5.2, eqBottom - eqHeights[b], 2.5, eqHeights[b], 1.2);
      targetCtx.fill();
    }

    // Seek bar + timestamps
    const barY = wy + 69;
    const ratio =
      snap.duration > 0 ? Math.min(1, Math.max(0, snap.currentTime / snap.duration)) : 0;
    roundRectPath(targetCtx, padX, barY, innerW, 3, 1.5);
    targetCtx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    targetCtx.fill();
    if (ratio > 0.005) {
      roundRectPath(targetCtx, padX, barY, Math.max(4, innerW * ratio), 3, 1.5);
      targetCtx.fillStyle = '#e29ab5';
      targetCtx.fill();
    }

    targetCtx.font = '500 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    targetCtx.fillStyle = '#a1a1aa';
    targetCtx.textAlign = 'left';
    targetCtx.fillText(formatWidgetTime(snap.currentTime), padX, wy + 79);
    targetCtx.textAlign = 'right';
    targetCtx.fillText(
      snap.duration > 0 ? formatWidgetTime(snap.duration) : '--:--',
      padX + innerW,
      wy + 79,
    );
    targetCtx.textAlign = 'left';

    // Transport controls: Shuffle · Prev · Play/Pause · Next  |  Mute + Volume slider
    const ctrlY = wy + 117;

    // Shuffle button (highlighted pill when shuffled)
    const shufCx = padX + 14;
    if (snap.isShuffled) {
      roundRectPath(targetCtx, shufCx - 14, ctrlY - 14, 28, 28, 6);
      targetCtx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      targetCtx.fill();
    }
    targetCtx.strokeStyle = snap.isShuffled ? '#e29ab5' : '#a1a1aa';
    targetCtx.lineWidth = 1.4;
    targetCtx.lineCap = 'round';
    targetCtx.lineJoin = 'round';
    targetCtx.beginPath();
    targetCtx.moveTo(shufCx - 5, ctrlY - 3.5);
    targetCtx.lineTo(shufCx + 5, ctrlY + 3.5);
    targetCtx.moveTo(shufCx - 5, ctrlY + 3.5);
    targetCtx.lineTo(shufCx + 5, ctrlY - 3.5);
    targetCtx.moveTo(shufCx + 2.5, ctrlY - 3.5);
    targetCtx.lineTo(shufCx + 5.5, ctrlY - 3.5);
    targetCtx.lineTo(shufCx + 5.5, ctrlY - 0.5);
    targetCtx.moveTo(shufCx + 2.5, ctrlY + 3.5);
    targetCtx.lineTo(shufCx + 5.5, ctrlY + 3.5);
    targetCtx.lineTo(shufCx + 5.5, ctrlY + 0.5);
    targetCtx.stroke();

    // Previous track (SkipBack)
    const prevCx = padX + 43;
    targetCtx.fillStyle = '#d4d4d8';
    targetCtx.fillRect(prevCx - 5, ctrlY - 4.5, 1.8, 9);
    targetCtx.beginPath();
    targetCtx.moveTo(prevCx + 4.5, ctrlY - 4.5);
    targetCtx.lineTo(prevCx - 2, ctrlY);
    targetCtx.lineTo(prevCx + 4.5, ctrlY + 4.5);
    targetCtx.closePath();
    targetCtx.fill();

    // Play / Pause circle
    const playCx = padX + 74;
    targetCtx.beginPath();
    targetCtx.arc(playCx, ctrlY, 15.5, 0, Math.PI * 2);
    targetCtx.fillStyle = '#f4f4f5';
    targetCtx.fill();
    targetCtx.fillStyle = '#11141a';
    if (snap.isPlaying) {
      targetCtx.fillRect(playCx - 4, ctrlY - 5, 2.8, 10);
      targetCtx.fillRect(playCx + 1.2, ctrlY - 5, 2.8, 10);
    } else {
      targetCtx.beginPath();
      targetCtx.moveTo(playCx - 3.5, ctrlY - 5.5);
      targetCtx.lineTo(playCx + 5.5, ctrlY);
      targetCtx.lineTo(playCx - 3.5, ctrlY + 5.5);
      targetCtx.closePath();
      targetCtx.fill();
    }

    // Next track (SkipForward)
    const nextCx = padX + 105;
    targetCtx.fillStyle = '#d4d4d8';
    targetCtx.beginPath();
    targetCtx.moveTo(nextCx - 4.5, ctrlY - 4.5);
    targetCtx.lineTo(nextCx + 2, ctrlY);
    targetCtx.lineTo(nextCx - 4.5, ctrlY + 4.5);
    targetCtx.closePath();
    targetCtx.fill();
    targetCtx.fillRect(nextCx + 3.2, ctrlY - 4.5, 1.8, 9);

    // Volume speaker icon + 58px slider
    const spkX = padX + 140;
    targetCtx.fillStyle = '#a1a1aa';
    targetCtx.beginPath();
    targetCtx.moveTo(spkX, ctrlY - 2);
    targetCtx.lineTo(spkX + 3, ctrlY - 2);
    targetCtx.lineTo(spkX + 6.5, ctrlY - 5);
    targetCtx.lineTo(spkX + 6.5, ctrlY + 5);
    targetCtx.lineTo(spkX + 3, ctrlY + 2);
    targetCtx.lineTo(spkX, ctrlY + 2);
    targetCtx.closePath();
    targetCtx.fill();
    targetCtx.strokeStyle = '#a1a1aa';
    targetCtx.lineWidth = 1.3;
    if (snap.isMuted || snap.volume <= 0.01) {
      targetCtx.beginPath();
      targetCtx.moveTo(spkX + 8.5, ctrlY - 2.5);
      targetCtx.lineTo(spkX + 12, ctrlY + 2.5);
      targetCtx.moveTo(spkX + 12, ctrlY - 2.5);
      targetCtx.lineTo(spkX + 8.5, ctrlY + 2.5);
      targetCtx.stroke();
    } else {
      targetCtx.beginPath();
      targetCtx.arc(spkX + 7.2, ctrlY, 3.2, -0.75, 0.75);
      targetCtx.stroke();
    }

    const vxBar = padX + innerW - 58;
    const volRatio = snap.isMuted ? 0 : snap.volume;
    roundRectPath(targetCtx, vxBar, ctrlY - 1.5, 58, 3, 1.5);
    targetCtx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    targetCtx.fill();
    if (volRatio > 0.01) {
      roundRectPath(targetCtx, vxBar, ctrlY - 1.5, Math.max(3, 58 * volRatio), 3, 1.5);
      targetCtx.fillStyle = '#e4e4e7';
      targetCtx.fill();
    }

    // Footer hairline + 3D Desk Speaker label + Tracks pill
    const footLineY = wy + 143;
    targetCtx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    targetCtx.fillRect(padX, footLineY, innerW, 1);

    // Tiny speaker icon (no label text)
    const footY = wy + 154;
    targetCtx.strokeStyle = 'rgba(226, 154, 181, 0.9)';
    targetCtx.lineWidth = 1.25;
    roundRectPath(targetCtx, padX + 1, footY, 9, 11.5, 2);
    targetCtx.stroke();
    targetCtx.beginPath();
    targetCtx.arc(padX + 5.5, footY + 7.2, 2.1, 0, Math.PI * 2);
    targetCtx.stroke();

    // Right "Tracks" button with list icon
    const trkX = padX + innerW;
    targetCtx.font = `500 10px ${DESKTOP_FONT_STACK}`;
    targetCtx.textAlign = 'right';
    targetCtx.fillStyle = '#a1a1aa';
    targetCtx.fillText('Tracks', trkX - 6, footY + 1);
    targetCtx.fillRect(trkX - 52, footY + 2.5, 7.5, 1.3);
    targetCtx.fillRect(trkX - 52, footY + 5.7, 7.5, 1.3);
    targetCtx.fillRect(trkX - 52, footY + 8.9, 5.2, 1.3);
    targetCtx.textAlign = 'left';
    targetCtx.restore();
  }

  function drawOpenWindow(targetCtx: CanvasRenderingContext2D) {
    if (!desktopState.activeAppId || desktopState.minimized) return;
    const activeMeta = DESKTOP_APPS.find((a) => a.id === desktopState.activeAppId);
    if (!activeMeta) return;

    const wx = desktopState.maximized ? 0 : desktopState.winPos.x;
    const wy = desktopState.maximized ? 0 : desktopState.winPos.y;
    const ww = desktopState.maximized ? MONITOR_VIRTUAL_W : DEFAULT_WIN_SIZE.w;
    const wh = desktopState.maximized ? DESKTOP_WORKAREA_H : DEFAULT_WIN_SIZE.h;
    const radius = desktopState.maximized ? 0 : 8;

    roundRectPath(targetCtx, wx, wy, ww, wh, radius);
    targetCtx.fillStyle = '#14171f';
    targetCtx.fill();
    if (!desktopState.maximized) {
      targetCtx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
      targetCtx.lineWidth = 1;
      targetCtx.stroke();
    }

    // Titlebar
    targetCtx.save();
    roundRectPath(targetCtx, wx, wy, ww, 32, radius);
    targetCtx.clip();
    targetCtx.fillStyle = '#1b1f2a';
    targetCtx.fillRect(wx, wy, ww, 32);
    targetCtx.restore();
    targetCtx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    targetCtx.fillRect(wx, wy + 31, ww, 1);

    drawAppIconTile(
      targetCtx,
      wx + 20,
      wy + 16,
      16,
      4,
      activeMeta.iconBg,
      activeMeta.accent,
      activeMeta.iconGlyph,
      iconImages.get(activeMeta.id),
    );

    targetCtx.font = `600 11px ${DESKTOP_FONT_STACK}`;
    targetCtx.fillStyle = '#e4e4e7';
    targetCtx.textAlign = 'left';
    targetCtx.textBaseline = 'middle';
    targetCtx.fillText(activeMeta.name, wx + 36, wy + 16);

    drawAppIconTile(
      targetCtx,
      wx + ww * 0.5,
      wy + wh * 0.45,
      64,
      16,
      activeMeta.iconBg,
      activeMeta.accent,
      activeMeta.iconGlyph,
      iconImages.get(activeMeta.id),
    );
    targetCtx.textAlign = 'center';
    targetCtx.font = `700 18px ${DESKTOP_FONT_STACK}`;
    targetCtx.fillStyle = '#ffffff';
    targetCtx.fillText(activeMeta.name, wx + ww * 0.5, wy + wh * 0.45 + 54);
    targetCtx.font = `500 12px ${DESKTOP_FONT_STACK}`;
    targetCtx.fillStyle = '#9ca3af';
    targetCtx.fillText(`${activeMeta.category} — Running`, wx + ww * 0.5, wy + wh * 0.45 + 74);
    targetCtx.textAlign = 'left';
    targetCtx.textBaseline = 'alphabetic';
  }

  function drawDesktopLayer(allowIncrementalMusic = false) {
    const baseWasClean = !desktopBaseDirty && desktopLayerCache !== null;
    if (!baseWasClean) {
      rebuildDesktopBaseCache();
    }
    if (!desktopLayerCache) return;

    const canPatchMusicOnly =
      allowIncrementalMusic &&
      lastDrawnIsFullDesktop &&
      baseWasClean &&
      !desktopDynamicDirty &&
      musicWidgetDirty &&
      (!desktopState.activeAppId || desktopState.minimized);

    if (canPatchMusicOnly) {
      const px = Math.max(0, MUSIC_WIDGET_X - 2);
      const py = Math.max(0, MUSIC_WIDGET_Y - 2);
      const pw = Math.min(MONITOR_VIRTUAL_W - px, MUSIC_WIDGET_W + 4);
      const ph = Math.min(DESKTOP_WORKAREA_H - py, MUSIC_WIDGET_H + 4);
      mctx.save();
      mctx.beginPath();
      mctx.rect(px, py, pw, ph);
      mctx.clip();
      mctx.drawImage(
        desktopLayerCache,
        px * DPR_SCALE,
        py * DPR_SCALE,
        pw * DPR_SCALE,
        ph * DPR_SCALE,
        px,
        py,
        pw,
        ph,
      );
      drawMusicWidget(mctx);
      mctx.restore();
      musicWidgetDirty = false;
      return;
    }

    mctx.drawImage(desktopLayerCache, 0, 0, MONITOR_VIRTUAL_W, MONITOR_VIRTUAL_H);
    drawMusicWidget(mctx);
    drawOpenWindow(mctx);
    drawTaskbar(mctx);
    desktopDynamicDirty = false;
    musicWidgetDirty = false;
    lastDrawnIsFullDesktop = true;
  }

  function drawMonitorOS(force = false): boolean {
    if (powerState !== 'off' && !force && !isMonitorPotentiallyVisible()) {
      pendingTexRedraw = true;
      return false;
    }
    pendingTexRedraw = false;

    mctx.save();
    mctx.setTransform(DPR_SCALE, 0, 0, DPR_SCALE, 0, 0);

    if (powerState === 'off') {
      lastDrawnIsFullDesktop = false;
      drawOffScreen();
      mctx.restore();
      monTex.needsUpdate = true;
      return true;
    }

    if (powerState === 'booting' && bootStartedAtMs !== null) {
      lastDrawnIsFullDesktop = false;
      const p = Math.min(1, Math.max(0, (performance.now() - bootStartedAtMs) / MONITOR_BOOT_DURATION_MS));
      if (p < 0.86) {
        drawBootScreen(p);
        mctx.restore();
        monTex.needsUpdate = true;
        return true;
      }
      // Crossfade final 14% directly into cached desktop so handoff to DesktopMonitorOverlay is seamless
      drawDesktopLayer(false);
      lastDrawnIsFullDesktop = false;
      const curtainAlpha = 1 - (p - 0.86) / 0.14;
      if (curtainAlpha > 0.01) {
        mctx.save();
        mctx.globalAlpha = curtainAlpha;
        drawBootScreen(1);
        mctx.restore();
      }
      mctx.restore();
      monTex.needsUpdate = true;
      return true;
    }

    drawDesktopLayer(true);
    mctx.restore();
    monTex.needsUpdate = true;
    return true;
  }

  let iconsRequested = false;
  let iconIdleTimerId = 0;
  let desktopCacheWarmTimerId = 0;
  let iconRedrawRafId = 0;
  let monitorDisposed = false;

  function scheduleIconLoadRedraw() {
    if (monitorDisposed) return;
    desktopBaseDirty = true;
    desktopDynamicDirty = true;
    if (powerState === 'off' || iconRedrawRafId !== 0) return;
    iconRedrawRafId = requestAnimationFrame(() => {
      iconRedrawRafId = 0;
      if (!monitorDisposed && powerState !== 'off') {
        drawMonitorOS();
      }
    });
  }

  function ensureDesktopIconsLoaded() {
    if (iconsRequested || monitorDisposed) return;
    iconsRequested = true;
    ensureWallpaperCache();
    let pendingCount = DESKTOP_APPS.length;
    const onIconSettled = () => {
      pendingCount -= 1;
      desktopBaseDirty = true;
      desktopDynamicDirty = true;
      if (pendingCount <= 0) {
        if (!monitorDisposed && powerState === 'off') {
          const scheduleIdleCacheRebuild = () => {
            if (monitorDisposed || powerState !== 'off') return;
            if (shouldPauseWarmup?.()) {
              desktopCacheWarmTimerId = window.setTimeout(scheduleIdleCacheRebuild, 220);
              return;
            }
            desktopCacheWarmTimerId = window.setTimeout(() => {
              if (!monitorDisposed && powerState === 'off' && !shouldPauseWarmup?.()) {
                rebuildDesktopBaseCache();
              }
            }, 0);
          };
          scheduleIdleCacheRebuild();
        } else {
          scheduleIconLoadRedraw();
        }
      }
    };
    for (const app of DESKTOP_APPS) {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (typeof img.decode === 'function') {
          img.decode().then(onIconSettled, onIconSettled);
        } else {
          onIconSettled();
        }
      };
      img.onerror = onIconSettled;
      img.src = app.iconSrc;
      iconImages.set(app.id, img);
    }
  }

  // Defer desktop icon prewarm until monitor powers on or post-interaction Stage 2 idle background
  const scheduleIconsPrewarm = (delayMs: number) => {
    if (iconsRequested || monitorDisposed) return;
    iconIdleTimerId = window.setTimeout(() => {
      if (monitorDisposed || iconsRequested) return;
      if (shouldPauseWarmup?.()) {
        scheduleIconsPrewarm(240);
        return;
      }
      ensureDesktopIconsLoaded();
    }, delayMs);
  };

  let lastMusicCanvasKey = '';
  const unsubscribeMusic = bedroomAudio.subscribeMusic(() => {
    const s = bedroomAudio.getMusicSnapshot();
    const wholeSec = Number.isFinite(s.currentTime) ? Math.floor(s.currentTime) : 0;
    const key = `${s.track.id}:${s.isPlaying ? 1 : 0}:${s.isShuffled ? 1 : 0}:${s.isMuted ? 1 : 0}:${Math.round(s.volume * 50)}:${Math.round(s.duration)}:${wholeSec}`;
    if (key !== lastMusicCanvasKey) {
      lastMusicCanvasKey = key;
      musicWidgetDirty = true;
      if (powerState !== 'off') {
        drawMonitorOS();
      }
    }
  });
  const unsubscribeGithub = subscribeGithubContributions(() => {
    desktopBaseDirty = true;
    desktopDynamicDirty = true;
    if (powerState !== 'off') {
      drawMonitorOS();
    }
  });

  drawMonitorOS(true);

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();

  function raycastScreenUV(clientX: number, clientY: number): THREE.Vector2 | null {
    if (getViewportSize) {
      const vp = getViewportSize();
      const left = vp.left ?? 0;
      const top = vp.top ?? 0;
      const w = vp.width || 1;
      const h = vp.height || 1;
      pointer.x = ((clientX - left) / w) * 2 - 1;
      pointer.y = -((clientY - top) / h) * 2 + 1;
    } else {
      const rect = domElement.getBoundingClientRect();
      const w = rect.width || domElement.clientWidth || window.innerWidth || 1;
      const h = rect.height || domElement.clientHeight || window.innerHeight || 1;
      pointer.x = ((clientX - rect.left) / w) * 2 - 1;
      pointer.y = -((clientY - rect.top) / h) * 2 + 1;
    }
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObject(monMesh, false);
    if (hits.length === 0 || !hits[0].uv) return null;
    return hits[0].uv;
  }

  function findIconFromUV(uv: THREE.Vector2): number {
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

  const screenCorners = [cornerTL, cornerTR, cornerBL, cornerBR] as const;
  let lastBootDrawMs = 0;
  let lastClockCheckSec = -1;

  return {
    worksCamPos,
    worksCamTarget,
    mobileWorksCamPos,
    mobileWorksCamTarget,
    update(
      nowSec: number,
      overlayOccluded = false,
      isCameraFlying = false,
      isMirrorPotentiallyVisible = false,
    ): boolean {
      lastOverlayOccluded = overlayOccluded;
      lastMirrorVisible = isMirrorPotentiallyVisible;

      if (powerState === 'booting' && bootStartedAtMs !== null) {
        const nowMs = performance.now();
        const elapsed = nowMs - bootStartedAtMs;
        const t = Math.min(1, Math.max(0, elapsed / MONITOR_BOOT_DURATION_MS));
        monitorLight.visible = true;
        monitorLight.intensity = FULL_MONITOR_LIGHT * Math.min(1, t * 2.2);
        if (elapsed >= MONITOR_BOOT_DURATION_MS) {
          powerState = 'on';
          monitorLight.intensity = FULL_MONITOR_LIGHT;
          desktopDynamicDirty = true;
          const redrew = drawMonitorOS(true);
          onPowerChange?.('on', bootStartedAtMs);
          return redrew;
        } else if (!overlayOccluded) {
          const bootIntervalMs = isCameraFlying ? 110 : 65;
          if (nowMs - lastBootDrawMs >= bootIntervalMs) {
            lastBootDrawMs = nowMs;
            return drawMonitorOS();
          }
        }
        return false;
      }
      if (powerState !== 'on') return false;

      const wholeSec = Math.floor(nowSec);
      if (wholeSec !== lastClockCheckSec) {
        lastClockCheckSec = wholeSec;
        const now = new Date();
        const key = `${now.getHours()}:${now.getMinutes()}`;
        if (key !== lastMinuteKey) {
          lastMinuteKey = key;
          desktopDynamicDirty = true;
          return drawMonitorOS();
        }
      }

      if (pendingTexRedraw && isMonitorPotentiallyVisible()) {
        return drawMonitorOS(true);
      }
      return false;
    },
    powerOn() {
      if (powerState !== 'off') {
        return;
      }
      powerState = 'booting';
      bootStartedAtMs = performance.now();
      lastBootDrawMs = 0;
      monitorLight.visible = true;
      monitorLight.intensity = FULL_MONITOR_LIGHT * 0.2;
      if (!iconsRequested) {
        ensureDesktopIconsLoaded();
      }
      onPowerChange?.('booting', bootStartedAtMs);
    },
    warmIcons() {
      if (!iconsRequested && !monitorDisposed) {
        scheduleIconsPrewarm(0);
      }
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
        desktopDynamicDirty = true;
        if (powerState !== 'off') {
          drawMonitorOS();
        }
      }
    },
    syncDesktopState(nextState: DesktopSyncedState): boolean {
      const sameCore =
        desktopState.activeAppId === nextState.activeAppId &&
        desktopState.minimized === nextState.minimized &&
        desktopState.maximized === nextState.maximized &&
        desktopState.winPos.x === nextState.winPos.x &&
        desktopState.winPos.y === nextState.winPos.y &&
        desktopState.openApps.length === nextState.openApps.length &&
        desktopState.openApps.every((id, idx) => id === nextState.openApps[idx]);

      let sameIcons = true;
      for (const app of DESKTOP_APPS) {
        const a = desktopState.iconPositions[app.id];
        const b = nextState.iconPositions[app.id];
        if (!a || !b || a.x !== b.x || a.y !== b.y) {
          sameIcons = false;
          break;
        }
      }
      if (sameCore && sameIcons) return false;

      desktopState = {
        activeAppId: nextState.activeAppId,
        openApps: [...nextState.openApps],
        minimized: nextState.minimized,
        maximized: nextState.maximized,
        winPos: { ...nextState.winPos },
        iconPositions: { ...nextState.iconPositions },
      };
      if (!sameIcons) {
        desktopBaseDirty = true;
      }
      desktopDynamicDirty = true;
      if (powerState !== 'off') {
        drawMonitorOS();
      }
      return true;
    },
    getViewportRect(viewportW?: number, viewportH?: number): MonitorViewportRect | null {
      camera.updateMatrixWorld();
      const w = viewportW || domElement.clientWidth || window.innerWidth || 1;
      const h = viewportH || domElement.clientHeight || window.innerHeight || 1;

      for (let i = 0; i < 4; i++) {
        projTmp[i].copy(screenCorners[i]).project(camera);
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
        desktopBaseDirty = true;
        desktopDynamicDirty = true;
        drawMonitorOS();
      }
    },
    inspectPointerUp(clientX: number, clientY: number) {
      const uv = raycastScreenUV(clientX, clientY);
      if (!uv) return { hitScreen: false, handledIcon: false };
      if (powerState !== 'on') return { hitScreen: true, handledIcon: false };
      const idx = findIconFromUV(uv);
      if (idx < 0) return { hitScreen: true, handledIcon: false };
      const app = DESKTOP_APPS[idx];
      if (app && onOpenApp) {
        onOpenApp(app.id);
      }
      return { hitScreen: true, handledIcon: true };
    },
    inspectPointerMove(clientX: number, clientY: number) {
      const uv = raycastScreenUV(clientX, clientY);
      if (!uv) {
        if (powerState !== 'on' || hoverIdx !== -1) {
          if (hoverIdx !== -1) {
            hoverIdx = -1;
            desktopBaseDirty = true;
            desktopDynamicDirty = true;
            if (powerState === 'on') drawMonitorOS();
          }
        }
        return { hitScreen: false, hitIcon: false };
      }
      if (powerState !== 'on') {
        if (hoverIdx !== -1) {
          hoverIdx = -1;
          desktopBaseDirty = true;
          desktopDynamicDirty = true;
        }
        return { hitScreen: true, hitIcon: false };
      }
      const idx = findIconFromUV(uv);
      if (idx !== hoverIdx) {
        hoverIdx = idx;
        desktopBaseDirty = true;
        desktopDynamicDirty = true;
        drawMonitorOS();
      }
      return { hitScreen: true, hitIcon: idx >= 0 };
    },
    handlePointerUp(clientX: number, clientY: number): boolean {
      if (powerState !== 'on') return false;
      const uv = raycastScreenUV(clientX, clientY);
      if (!uv) return false;
      const idx = findIconFromUV(uv);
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
          desktopBaseDirty = true;
          desktopDynamicDirty = true;
          drawMonitorOS();
        }
        return false;
      }
      const uv = raycastScreenUV(clientX, clientY);
      const idx = uv ? findIconFromUV(uv) : -1;
      if (idx !== hoverIdx) {
        hoverIdx = idx;
        desktopBaseDirty = true;
        desktopDynamicDirty = true;
        drawMonitorOS();
      }
      return idx >= 0;
    },
    dispose() {
      monitorDisposed = true;
      window.clearTimeout(wallpaperWarmTimerId);
      window.clearTimeout(iconIdleTimerId);
      window.clearTimeout(desktopCacheWarmTimerId);
      if (iconRedrawRafId !== 0) {
        cancelAnimationFrame(iconRedrawRafId);
        iconRedrawRafId = 0;
      }
      unsubscribeMusic();
      unsubscribeGithub();
      if (wallpaperImg !== cachedWallpaper) {
        wallpaperImg.onload = null;
      }
      wallpaperCache = null;
      desktopLayerCache = null;
      desktopLayerCtx = null;
      if (monNormalEntry && meshEntries) {
        const idx = meshEntries.indexOf(monNormalEntry);
        if (idx >= 0) meshEntries.splice(idx, 1);
      }
      monGeo.dispose();
      monMat.dispose();
      monTex.dispose();
      roomRoot.remove(monMesh);
      roomRoot.remove(monitorLight);
    },
  };
}
