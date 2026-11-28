import * as THREE from 'three';
import { linearHex } from './colorUtils';
import type { DesktopSyncedState, MonitorViewportRect } from '../types/scene';
import { DESKTOP_APPS, type DesktopAppId } from '../components/desktop/types';
import {
  createInitialDesktopSyncedState,
  DESKTOP_FONT_STACK,
  DESKTOP_WORKAREA_H,
  formatDesktopClock,
  MONITOR_TASKBAR_H,
  MONITOR_VIRTUAL_H,
  MONITOR_VIRTUAL_W,
  DEFAULT_WIN_SIZE,
} from './desktopLayout';

export { MONITOR_TASKBAR_H, MONITOR_VIRTUAL_H, MONITOR_VIRTUAL_W };

export interface MonitorOSController {
  worksCamPos: THREE.Vector3;
  worksCamTarget: THREE.Vector3;
  update: (nowSec: number) => void;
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
  const { roomRoot, camera, domElement, maxAniso, monitorTransform, onOpenApp } = opts;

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

  // Soft neutral monitor glow on desk & keyboard
  const monitorLight = new THREE.PointLight(linearHex(0xfff1e2), 0.045 * Math.PI, 1.2, 1.0);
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

  function drawLinuxDesktopWallpaper() {
    // Clean flat geometric Linux (GNOME Adwaita Dark / Arch) vector facets — cached once at 2x Retina
    const h = MONITOR_VIRTUAL_H - MONITOR_TASKBAR_H;
    if (!wallpaperCache) {
      wallpaperCache = document.createElement('canvas');
      wallpaperCache.width = MONITOR_VIRTUAL_W * DPR_SCALE;
      wallpaperCache.height = h * DPR_SCALE;
      const wctx = wallpaperCache.getContext('2d');
      if (wctx) {
        wctx.setTransform(DPR_SCALE, 0, 0, DPR_SCALE, 0, 0);
        const wFillPoly = (pts: Array<[number, number]>, color: string) => {
          wctx.fillStyle = color;
          wctx.beginPath();
          wctx.moveTo(pts[0][0], pts[0][1]);
          for (let i = 1; i < pts.length; i++) {
            wctx.lineTo(pts[i][0], pts[i][1]);
          }
          wctx.closePath();
          wctx.fill();
        };
        wFillPoly([[0, 0], [1024, 0], [1024, h], [0, h]], '#1b1f27');
        wFillPoly([[0, 0], [680, 0], [410, h], [0, h]], '#20252f');
        wFillPoly([[680, 0], [1024, 0], [1024, 390], [490, 260]], '#252b37');
        wFillPoly([[490, 260], [1024, 390], [1024, h], [340, h]], '#181c24');
        wFillPoly([[210, 0], [680, 0], [490, 260], [120, 175]], '#28303d');
        wFillPoly([[0, 190], [490, 260], [340, h], [0, h]], '#1d222b');
        wFillPoly([[490, 260], [820, 140], [1024, 390]], '#2c3442');
        wFillPoly([[340, h], [490, 260], [735, h]], '#222832');
      }
    }
    if (wallpaperCache) {
      mctx.drawImage(wallpaperCache, 0, 0, MONITOR_VIRTUAL_W, h);
    } else {
      fillPoly([[0, 0], [1024, 0], [1024, h], [0, h]], '#1b1f27');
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

        roundRectPath(mctx, bx, tbY + 6, bw, 32, 7);
        mctx.fillStyle = isFocused ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 255, 255, 0.06)';
        mctx.fill();
        mctx.strokeStyle = isFocused ? 'rgba(56, 189, 248, 0.5)' : 'rgba(255, 255, 255, 0.1)';
        mctx.lineWidth = 1;
        mctx.stroke();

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

  function drawMonitorOS() {
    mctx.save();
    mctx.setTransform(DPR_SCALE, 0, 0, DPR_SCALE, 0, 0);

    // 1. Clean Linux geometric dark wallpaper (exact 1024x576 above taskbar)
    drawLinuxDesktopWallpaper();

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

    mctx.restore();
    monTex.needsUpdate = true;
  }

  for (const app of DESKTOP_APPS) {
    const img = new Image();
    img.onload = () => drawMonitorOS();
    img.src = app.iconSrc;
    iconImages.set(app.id, img);
  }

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

  return {
    worksCamPos,
    worksCamTarget,
    update(_nowSec: number) {
      const now = new Date();
      const key = `${now.getHours()}:${now.getMinutes()}`;
      if (key !== lastMinuteKey) {
        lastMinuteKey = key;
        drawMonitorOS();
      }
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
      const idx = hitMonitorIcon(clientX, clientY);
      if (idx < 0) return false;
      const app = DESKTOP_APPS[idx];
      if (app && onOpenApp) {
        onOpenApp(app.id);
      }
      return true;
    },
    handlePointerMove(clientX: number, clientY: number): boolean {
      const idx = hitMonitorIcon(clientX, clientY);
      if (idx !== hoverIdx) {
        hoverIdx = idx;
        drawMonitorOS();
      }
      return idx >= 0;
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
