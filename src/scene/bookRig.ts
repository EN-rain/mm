import * as THREE from 'three';
import type { BookPageState, CertificatePreviewItem, MeshNormalEntry } from '../types/scene';
import { linearHex } from './colorUtils';
import { bedroomAudio } from './bedroomAudio';
import {
  getDesktopSpreadSlotIndices,
  getDesktopTurnSlotIndices,
  getMobileSpreadSlotIndex,
} from './bookSpreadSlots';
import { getBookCoverStepRate } from './aboutTiming';

const ABOUT_ME_PHOTO = '/assets/diary/about.webp';
const INTERNSHIP_PHOTO = '/assets/diary/internship.webp';
const GRADUATION_PHOTO = '/assets/diary/graduation.webp';

// 1st Certification page: single featured certificate (Best Capstone Project Award, full framed image).
const FEATURED_CERTIFICATE: CertificatePreviewItem = {
  id: 'best-capstone-award',
  title: 'Best Capstone Project Award — CHEMQuest',
  issuer: 'Western Institute of Technology',
  src: '/assets/certificates/cert-capstone-award.webp',
};

// Remaining Certification pages: images only, 2 certificates per page, ranked by credential depth & prestige.
const GALLERY_CERTIFICATES: CertificatePreviewItem[] = [
  {
    id: 'cisco-js-essentials-1',
    title: 'JavaScript Essentials 1',
    issuer: 'Cisco Networking Academy · OpenEDG JS Institute',
    src: '/assets/certificates/cert-js-essentials.webp',
  },
  {
    id: 'tesda-microsoft-cybersecurity',
    title: 'Microsoft Cybersecurity Course: Security, Compliance, and Identity Fundamentals',
    issuer: 'TESDA Online Program',
    src: '/assets/certificates/cert-tesda-cybersecurity.webp',
  },
  {
    id: 'programming-hub-java',
    title: 'Java Certification Course',
    issuer: 'Programming Hub · Google Developers Launchpad',
    src: '/assets/certificates/cert-java.webp',
  },
  {
    id: 'coursera-python',
    title: 'Create Your First Python Program From UST',
    issuer: 'Coursera Project Network',
    src: '/assets/certificates/cert-coursera-1.webp',
  },
  {
    id: 'coursera-wordpress',
    title: 'Build a Free Website with WordPress',
    issuer: 'Coursera Project Network',
    src: '/assets/certificates/cert-coursera-2.webp',
  },
];

const ALL_CERTIFICATES: CertificatePreviewItem[] = [
  FEATURED_CERTIFICATE,
  ...GALLERY_CERTIFICATES,
];

interface PageCertHotspot {
  cert: CertificatePreviewItem;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface BookRigController {
  group: THREE.Group;
  openFromHud: () => void;
  closeFromHud: () => void;
  syncViewportMode: () => void;
  turnPage: (direction: 'next' | 'prev', closeOnBounds?: boolean) => boolean;
  getPageState: () => BookPageState;
  getOpenProgress: () => number;
  update: (dt: number) => void;
  handlePointerUp: (clientX: number, clientY: number) => boolean;
  hitTest: (clientX: number, clientY: number) => THREE.Intersection | null;
  hitCertificate: (clientX: number, clientY: number) => CertificatePreviewItem | null;
  isAnimating: () => boolean;
  dispose: () => void;
}

interface BookRigOptions {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  domElement: HTMLCanvasElement;
  tablePos: THREE.Vector3;
  maxAniso: number;
  normalMatFront: THREE.MeshNormalMaterial;
  meshEntries: MeshNormalEntry[];
  isMobileViewport?: () => boolean;
  shouldPauseWarmup?: () => boolean;
  getViewportSize?: () => { left?: number; top?: number; width: number; height: number };
  onTextureReady?: (tex: THREE.Texture) => void;
  onZoomOpen: () => void;
  onZoomClosed: () => void;
  onPageChange?: (state: BookPageState) => void;
  onSelectCertificate?: (
    cert: CertificatePreviewItem,
    allCerts: CertificatePreviewItem[],
  ) => void;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0.0, Math.min(1.0, (x - e0) / (e1 - e0)));
  return t * t * (3.0 - 2.0 * t);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function createHardcoverBookRig(opts: BookRigOptions): BookRigController {
  const {
    scene,
    camera,
    domElement,
    tablePos,
    maxAniso,
    normalMatFront,
    meshEntries,
    isMobileViewport,
    shouldPauseWarmup,
    getViewportSize,
    onTextureReady,
    onZoomOpen,
    onZoomClosed,
    onPageChange,
    onSelectCertificate,
  } = opts;

  const W = 0.148;
  const D = 0.204;
  const BOARD_T = 0.0034;
  const SPINE_T = 0.0022;
  const OVERHANG = 0.0032;
  const CORNER_R = 0.0055;
  const BEVEL_R = 0.0009;
  const GROOVE_W = 0.0032;
  const GROOVE_D = 0.0009;
  const INNER_H = 0.0145;
  const PAGE_W = W - OVERHANG;
  const PAGE_D = D - 2.0 * OVERHANG;
  const R_CLOSED = (INNER_H + BOARD_T) * 0.5;
  const SPINE_ARC = Math.PI * R_CLOSED;

  const disposableTextures: THREE.Texture[] = [];
  const disposableGeometries: THREE.BufferGeometry[] = [];
  const disposableMaterials: THREE.Material[] = [];

  // Defer loading book photos & certificates until the book is opened or the browser is idle,
  // and stagger image onload canvas redraws 1 per frame while pausing idle warmups during nav transitions.
  const deferredImageTasks: Array<() => void> = [];
  const pendingImageRedraws: Array<() => void> = [];
  let imageRedrawRafId = 0;
  let imageRedrawRetryTimerId = 0;
  let idlePrefetchTimerId = 0;
  let idlePrefetchCallbackId = 0;
  let idleWarmRafId = 0;
  let bookImagesTriggered = false;
  let bookDisposed = false;

  function pumpPendingImageRedraws() {
    imageRedrawRafId = 0;
    if (bookDisposed || pendingImageRedraws.length === 0) return;
    if (stage === 0 && shouldPauseWarmup?.()) {
      if (imageRedrawRetryTimerId === 0) {
        imageRedrawRetryTimerId = window.setTimeout(() => {
          imageRedrawRetryTimerId = 0;
          if (!bookDisposed && pendingImageRedraws.length > 0 && imageRedrawRafId === 0) {
            imageRedrawRafId = requestAnimationFrame(pumpPendingImageRedraws);
          }
        }, 160);
      }
      return;
    }
    const nextTask = pendingImageRedraws.shift();
    nextTask?.();
    if (!bookDisposed && pendingImageRedraws.length > 0) {
      imageRedrawRafId = requestAnimationFrame(pumpPendingImageRedraws);
    }
  }

  function scheduleBookImageRedraw(task: () => void) {
    if (bookDisposed) return;
    pendingImageRedraws.push(task);
    if (imageRedrawRafId === 0) {
      imageRedrawRafId = requestAnimationFrame(pumpPendingImageRedraws);
    }
  }

  function queueBookImage(src: string, onLoad: (img: HTMLImageElement) => void) {
    const start = () => {
      if (bookDisposed) return;
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (bookDisposed) return;
        const commit = () => {
          if (!bookDisposed) {
            scheduleBookImageRedraw(() => {
              if (!bookDisposed) onLoad(img);
            });
          }
        };
        if (typeof img.decode === 'function') {
          img.decode().then(commit, commit);
        } else {
          commit();
        }
      };
      img.src = src;
    };
    if (bookImagesTriggered) {
      start();
    } else {
      deferredImageTasks.push(start);
    }
  }

  function ensureBookImagesLoaded() {
    if (bookImagesTriggered || bookDisposed) return;
    bookImagesTriggered = true;
    const tasks = deferredImageTasks.splice(0, deferredImageTasks.length);
    for (const run of tasks) run();
  }

  function scheduleNextIdleWarmStep() {
    if (bookDisposed || idleWarmRafId !== 0) return;
    idleWarmRafId = requestAnimationFrame(stepIdleWarm);
  }

  function stepIdleWarm() {
    idleWarmRafId = 0;
    if (bookDisposed) return;
    if (shouldPauseWarmup?.()) {
      idlePrefetchTimerId = window.setTimeout(scheduleNextIdleWarmStep, 220);
      return;
    }

    // Build at most one 768x1020 CanvasTexture per idle frame so post-reveal 60fps never spikes.
    if (!baseRightTexCache) {
      getBaseRightTex();
      scheduleNextIdleWarmStep();
      return;
    }

    if (isMobileBookMode()) {
      if (warmNextMobilePageSlot()) {
        scheduleNextIdleWarmStep();
        return;
      }
    } else if (warmNextDesktopPageSlot()) {
      scheduleNextIdleWarmStep();
      return;
    }

    ensureBookImagesLoaded();
  }

  const runIdleWarm = () => {
    idlePrefetchCallbackId = 0;
    if (bookDisposed) return;
    if (shouldPauseWarmup?.()) {
      idlePrefetchTimerId = window.setTimeout(scheduleIdleWarm, 220);
      return;
    }
    scheduleNextIdleWarmStep();
  };

  const scheduleIdleWarm = () => {
    idlePrefetchTimerId = 0;
    if (bookDisposed) return;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    };
    if (typeof win.requestIdleCallback === 'function') {
      idlePrefetchCallbackId = win.requestIdleCallback(runIdleWarm, { timeout: 1400 });
    } else {
      runIdleWarm();
    }
  };

  let idleWarmArmed = true;
  const removeIdleWarmListeners = () => {
    if (!idleWarmArmed) return;
    idleWarmArmed = false;
    window.removeEventListener('pointerdown', onFirstBookWarmInteraction);
    window.removeEventListener('keydown', onFirstBookWarmInteraction);
    window.removeEventListener('touchstart', onFirstBookWarmInteraction);
  };

  const onFirstBookWarmInteraction = () => {
    removeIdleWarmListeners();
    if (bookDisposed || idlePrefetchTimerId !== 0 || idleWarmRafId !== 0) return;
    idlePrefetchTimerId = window.setTimeout(scheduleIdleWarm, 180);
  };

  // Also arm after the intro reveal finishes (~2.2s) so Spread 1 is already built & uploaded to GPU
  // before the user clicks About (preventing a 3-canvas synchronous stall on frame 1 of the camera fly).
  idlePrefetchTimerId = window.setTimeout(scheduleIdleWarm, 2200);
  window.addEventListener('pointerdown', onFirstBookWarmInteraction, { passive: true, once: true });
  window.addEventListener('keydown', onFirstBookWarmInteraction, { passive: true, once: true });
  window.addEventListener('touchstart', onFirstBookWarmInteraction, { passive: true, once: true });

  // Procedural per-sheet striated page-edge texture + bumpMap
  function buildProceduralPageEdgeTextures() {
    const cw = 1024;
    const ch = 256;
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(cw, ch);
    const d = img.data;

    let seed = 42;
    function rnd() {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    const pageCount = 115;
    const period = ch / pageCount;
    const sheetLum = new Float32Array(pageCount + 4);
    for (let i = 0; i < sheetLum.length; i++) {
      const sig = i % 16 === 0 ? -0.07 : 0.0;
      sheetLum[i] = 1.0 + (rnd() - 0.5) * 0.11 + sig;
    }

    const wobbleArr = new Float32Array(cw);
    for (let x = 0; x < cw; x++) {
      const u = x / cw;
      wobbleArr[x] =
        (Math.sin(u * Math.PI * 10.0) * 0.35 + Math.sin(u * Math.PI * 23.0) * 0.18) * period;
    }

    for (let y = 0; y < ch; y++) {
      const v = y / ch;
      const edgeDist = Math.min(v, 1.0 - v);
      const occ = 0.76 + 0.24 * Math.min(1.0, edgeDist / 0.08);
      const wobbleShift = Math.sin(v * 4.0) * 0.12 * period;
      const rowOff = y * cw * 4;
      for (let x = 0; x < cw; x++) {
        const t = (y + wobbleArr[x] + wobbleShift) / period;
        const idx = Math.floor(t);
        const f = t - idx;
        const edgeF = Math.min(f, 1.0 - f) / 0.19;
        const gap = Math.exp(-edgeF * edgeF);
        let lum =
          sheetLum[((idx % sheetLum.length) + sheetLum.length) % sheetLum.length];
        lum *= (1.0 - gap * 0.38) * occ;
        const p = rowOff + x * 4;
        d[p] = Math.max(0, Math.min(255, (244 * lum) | 0));
        d[p + 1] = Math.max(0, Math.min(255, (235 * lum) | 0));
        d[p + 2] = Math.max(0, Math.min(255, (220 * lum) | 0));
        d[p + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    const colorTex = new THREE.CanvasTexture(canvas);
    colorTex.colorSpace = THREE.SRGBColorSpace;
    colorTex.wrapS = THREE.RepeatWrapping;
    colorTex.wrapT = THREE.ClampToEdgeWrapping;
    colorTex.anisotropy = Math.min(maxAniso, 8);

    const bumpTex = new THREE.CanvasTexture(canvas);
    bumpTex.wrapS = THREE.RepeatWrapping;
    bumpTex.wrapT = THREE.ClampToEdgeWrapping;
    bumpTex.anisotropy = Math.min(maxAniso, 8);

    disposableTextures.push(colorTex, bumpTex);
    return { map: colorTex, bumpMap: bumpTex };
  }

  // --- High-DPI Editorial Personal Diary Canvas Texture Builders (768x1020) ---
  const PW = 768;
  const PH = 1020;

  function makeCanvasTex(draw: (ctx: CanvasRenderingContext2D) => void): {
    tex: THREE.CanvasTexture;
    canvas: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D;
  } {
    const canvas = document.createElement('canvas');
    canvas.width = PW;
    canvas.height = PH;
    const ctx = canvas.getContext('2d')!;
    draw(ctx);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = Math.min(maxAniso, 8);
    disposableTextures.push(tex);
    onTextureReady?.(tex);
    return { tex, canvas, ctx };
  }

  function drawPaperBase(
    ctx: CanvasRenderingContext2D,
    side: 'left' | 'right',
    folio?: string,
    withWritingRules = false,
  ) {
    // Warm archival cotton cream paper
    ctx.fillStyle = '#faf5ed';
    ctx.fillRect(0, 0, PW, PH);

    // Subtle warm tonal fiber variation
    const paperGrad = ctx.createLinearGradient(0, 0, PW, PH);
    paperGrad.addColorStop(0, 'rgba(255, 252, 246, 0.35)');
    paperGrad.addColorStop(1, 'rgba(222, 206, 186, 0.22)');
    ctx.fillStyle = paperGrad;
    ctx.fillRect(0, 0, PW, PH);

    // Inner spine gutter shading
    const gutGrad =
      side === 'right'
        ? ctx.createLinearGradient(0, 0, 86, 0)
        : ctx.createLinearGradient(PW, 0, PW - 86, 0);
    gutGrad.addColorStop(0, 'rgba(78, 56, 48, 0.20)');
    gutGrad.addColorStop(0.45, 'rgba(78, 56, 48, 0.06)');
    gutGrad.addColorStop(1, 'rgba(78, 56, 48, 0.0)');
    ctx.fillStyle = gutGrad;
    ctx.fillRect(side === 'right' ? 0 : PW - 86, 0, 86, PH);

    // Fine outer editorial page border
    ctx.strokeStyle = 'rgba(116, 86, 98, 0.26)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(54, 52, PW - 108, PH - 104);

    if (withWritingRules) {
      ctx.strokeStyle = 'rgba(130, 108, 98, 0.16)';
      ctx.lineWidth = 1;
      for (let y = 148; y <= PH - 138; y += 44) {
        ctx.beginPath();
        ctx.moveTo(92, y);
        ctx.lineTo(PW - 92, y);
        ctx.stroke();
      }
    }

    if (folio) {
      ctx.fillStyle = '#8b7379';
      ctx.font = '500 20px Georgia, "Times New Roman", serif';
      ctx.textAlign = 'center';
      ctx.fillText(`—  ${folio}  —`, PW * 0.5, PH - 78);
      ctx.textAlign = 'left';
    }
  }

  function wrapEditorialText(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    maxW: number,
    lineH: number,
  ): number {
    const words = text.split(' ');
    let line = '';
    let curY = y;
    for (let i = 0; i < words.length; i++) {
      const test = line ? `${line} ${words[i]}` : words[i];
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, x, curY);
        line = words[i];
        curY += lineH;
      } else {
        line = test;
      }
    }
    if (line) {
      ctx.fillText(line, x, curY);
      curY += lineH;
    }
    return curY;
  }

  function buildBookCoverTex(): THREE.Texture {
    const { tex } = makeCanvasTex((ctx) => {
      // Deep plum-linen cloth base
      const bg = ctx.createLinearGradient(0, 0, PW, PH);
      bg.addColorStop(0, '#5a3a64');
      bg.addColorStop(0.55, '#6a4674');
      bg.addColorStop(1, '#52345b');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, PW, PH);

      // Subtle woven linen grain
      ctx.fillStyle = 'rgba(255, 248, 240, 0.03)';
      for (let y = 0; y < PH; y += 6) {
        ctx.fillRect(0, y, PW, 1);
      }
      ctx.fillStyle = 'rgba(20, 10, 26, 0.04)';
      for (let x = 0; x < PW; x += 6) {
        ctx.fillRect(x, 0, 1, PH);
      }

      // Spine hinge shadow along left edge
      const sp = ctx.createLinearGradient(0, 0, 74, 0);
      sp.addColorStop(0, 'rgba(20, 10, 24, 0.42)');
      sp.addColorStop(1, 'rgba(20, 10, 24, 0.0)');
      ctx.fillStyle = sp;
      ctx.fillRect(0, 0, 74, PH);

      // Double gold-leaf hairline framing
      ctx.strokeStyle = '#efe6da';
      ctx.lineWidth = 3;
      ctx.strokeRect(70, 62, PW - 140, PH - 124);

      ctx.strokeStyle = 'rgba(232, 206, 152, 0.65)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(86, 78, PW - 172, PH - 156);

      // Corner brass rivets
      ctx.fillStyle = '#e6c88a';
      const corners = [
        [106, 98],
        [PW - 106, 98],
        [106, PH - 98],
        [PW - 106, PH - 98],
      ];
      for (const [cx, cy] of corners) {
        ctx.beginPath();
        ctx.arc(cx, cy, 7, 0, Math.PI * 2);
        ctx.fill();
      }
    });
    return tex;
  }

  function buildPhotoPageTex(
    imageSrc: string,
    captionTitle: string,
    captionSub: string,
    folio: string,
    options: { orientation?: 'portrait' | 'landscape'; focalY?: number } = {},
  ): THREE.Texture {
    const orientation = options.orientation ?? 'portrait';
    const focalY = options.focalY ?? 0.5;

    const drawLayout = (ctx: CanvasRenderingContext2D, loadedImg?: HTMLImageElement) => {
      drawPaperBase(ctx, 'left', folio, false);

      // Archival photo mat frame centered on left page (portrait or landscape so group photos aren't cropped)
      const isLandscape = orientation === 'landscape';
      const fx = isLandscape ? 84 : 104;
      const fw = PW - fx * 2;
      const fh = isLandscape ? 462 : 682;
      const fy = isLandscape ? 210 : 122;

      // Soft paper lift shadow behind mounted photograph
      ctx.save();
      ctx.shadowColor = 'rgba(54, 38, 30, 0.16)';
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 6;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(fx, fy, fw, fh);
      ctx.restore();

      // Inner image bounds
      const pad = isLandscape ? 16 : 18;
      const ix = fx + pad;
      const iy = fy + pad;
      const iw = fw - pad * 2;
      const ih = fh - pad * 2;

      if (loadedImg && loadedImg.naturalWidth > 0) {
        // Cover-fit editorial photo inside the frame with configurable vertical focus
        const imgAspect = loadedImg.naturalWidth / loadedImg.naturalHeight;
        const boxAspect = iw / ih;
        let sx = 0;
        let sy = 0;
        let sw = loadedImg.naturalWidth;
        let sh = loadedImg.naturalHeight;
        if (imgAspect > boxAspect) {
          sw = loadedImg.naturalHeight * boxAspect;
          sx = (loadedImg.naturalWidth - sw) * 0.5;
        } else {
          sh = loadedImg.naturalWidth / boxAspect;
          sy = (loadedImg.naturalHeight - sh) * focalY;
        }
        ctx.drawImage(loadedImg, sx, sy, sw, sh, ix, iy, iw, ih);
      } else {
        // Clean warm archival placeholder tone while image decodes
        ctx.fillStyle = '#ebe3d6';
        ctx.fillRect(ix, iy, iw, ih);
      }

      // Subtle inner hairline frame
      ctx.strokeStyle = 'rgba(62, 48, 42, 0.18)';
      ctx.lineWidth = 1;
      ctx.strokeRect(ix, iy, iw, ih);

      // Minimalist linen tape corner accents
      ctx.fillStyle = 'rgba(232, 222, 204, 0.85)';
      ctx.save();
      ctx.translate(fx + 14, fy + 14);
      ctx.rotate(-0.68);
      ctx.fillRect(-34, -10, 68, 20);
      ctx.restore();

      ctx.save();
      ctx.translate(fx + fw - 14, fy + fh - 14);
      ctx.rotate(-0.68);
      ctx.fillRect(-34, -10, 68, 20);
      ctx.restore();

      // Clean editorial caption below photo
      ctx.textAlign = 'center';
      ctx.fillStyle = '#382a30';
      ctx.font = '600 24px Georgia, "Times New Roman", serif';
      ctx.fillText(captionTitle, PW * 0.5, fy + fh + 48);

      ctx.fillStyle = '#7e6a70';
      ctx.font = 'italic 19px Georgia, "Times New Roman", serif';
      ctx.fillText(captionSub, PW * 0.5, fy + fh + 78);
      ctx.textAlign = 'left';
    };

    const { tex, ctx } = makeCanvasTex((c) => drawLayout(c));
    queueBookImage(imageSrc, (img) => {
      drawLayout(ctx, img);
      tex.needsUpdate = true;
      onTextureReady?.(tex);
    });
    return tex;
  }

  const pageHotspots = new Map<THREE.Texture, PageCertHotspot[]>();

  function drawMobileFolioNav(
    ctx: CanvasRenderingContext2D,
    pageNum: number,
    totalPages: number,
  ) {
    const y = PH - 78;
    const prevLabel = pageNum <= 1 ? '‹  Close' : '‹  Prev';
    const nextLabel = pageNum >= totalPages ? 'Close  ›' : 'Next  ›';
    const folio = `${String(pageNum).padStart(2, '0')} / ${String(totalPages).padStart(2, '0')}`;

    ctx.fillStyle = '#7e5a6d';
    ctx.font = '600 18px "DM Sans", "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(prevLabel, 92, y);

    ctx.fillStyle = '#8b7379';
    ctx.font = '500 19px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.fillText(`—  ${folio}  —`, PW * 0.5, y);

    ctx.fillStyle = '#5a3454';
    ctx.font = '700 18px "DM Sans", "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(nextLabel, PW - 92, y);
    ctx.textAlign = 'left';
  }

  function buildMobileCombinedPageTex(cfg: {
    imageSrc: string;
    focalY?: number;
    kicker: string;
    title: string;
    subtitle: string;
    paragraphs: string[];
    entries?: Array<{ label: string; value: string; note?: string }>;
    pageNum: number;
    totalPages: number;
  }): THREE.Texture {
    const focalY = cfg.focalY ?? 0.5;

    const drawLayout = (ctx: CanvasRenderingContext2D, loadedImg?: HTMLImageElement) => {
      drawPaperBase(ctx, 'left', undefined, false);

      // TOP HALF: Framed archival photograph
      const fx = 92;
      const fy = 74;
      const fw = PW - fx * 2; // 584
      const fh = 312;

      ctx.save();
      ctx.shadowColor = 'rgba(54, 38, 30, 0.16)';
      ctx.shadowBlur = 16;
      ctx.shadowOffsetY = 5;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(fx, fy, fw, fh);
      ctx.restore();

      const pad = 12;
      const ix = fx + pad;
      const iy = fy + pad;
      const iw = fw - pad * 2;
      const ih = fh - pad * 2;

      if (loadedImg && loadedImg.naturalWidth > 0) {
        const imgAspect = loadedImg.naturalWidth / loadedImg.naturalHeight;
        const boxAspect = iw / ih;
        let sx = 0;
        let sy = 0;
        let sw = loadedImg.naturalWidth;
        let sh = loadedImg.naturalHeight;
        if (imgAspect > boxAspect) {
          sw = loadedImg.naturalHeight * boxAspect;
          sx = (loadedImg.naturalWidth - sw) * 0.5;
        } else {
          sh = loadedImg.naturalWidth / boxAspect;
          sy = (loadedImg.naturalHeight - sh) * focalY;
        }
        ctx.drawImage(loadedImg, sx, sy, sw, sh, ix, iy, iw, ih);
      } else {
        ctx.fillStyle = '#ebe3d6';
        ctx.fillRect(ix, iy, iw, ih);
      }

      ctx.strokeStyle = 'rgba(62, 48, 42, 0.18)';
      ctx.lineWidth = 1;
      ctx.strokeRect(ix, iy, iw, ih);

      // Minimalist linen tape corners
      ctx.fillStyle = 'rgba(232, 222, 204, 0.85)';
      ctx.save();
      ctx.translate(fx + 14, fy + 14);
      ctx.rotate(-0.68);
      ctx.fillRect(-30, -9, 60, 18);
      ctx.restore();

      ctx.save();
      ctx.translate(fx + fw - 14, fy + fh - 14);
      ctx.rotate(-0.68);
      ctx.fillRect(-30, -9, 60, 18);
      ctx.restore();

      // BOTTOM HALF: Editorial Description Below
      const x = 92;
      const maxW = PW - 184;
      let y = 424;

      ctx.fillStyle = '#8b6f76';
      ctx.font = '600 16px "DM Sans", "Segoe UI", system-ui, sans-serif';
      ctx.fillText(cfg.kicker, x, y);
      y += 36;

      ctx.fillStyle = '#2d1f28';
      ctx.font = '700 36px Georgia, "Times New Roman", serif';
      ctx.fillText(cfg.title, x, y);
      y += 25;

      ctx.fillStyle = '#6f5c64';
      ctx.font = 'italic 18.5px Georgia, "Times New Roman", serif';
      ctx.fillText(cfg.subtitle, x, y);
      y += 16;

      ctx.fillStyle = 'rgba(116, 86, 98, 0.35)';
      ctx.fillRect(x, y, maxW, 1.5);
      y += 28;

      ctx.fillStyle = '#3d2f36';
      ctx.font = '400 20px Georgia, "Times New Roman", serif';
      for (const para of cfg.paragraphs) {
        y = wrapEditorialText(ctx, para, x, y, maxW, 27);
        y += 10;
      }

      if (cfg.entries && cfg.entries.length > 0) {
        y += 4;
        for (let i = 0; i < cfg.entries.length; i++) {
          const ent = cfg.entries[i];
          if (y > PH - 120) break;
          ctx.fillStyle = 'rgba(116, 86, 98, 0.2)';
          ctx.fillRect(x, y, maxW, 1);
          y += 22;

          ctx.fillStyle = '#2d1f28';
          ctx.font = '700 19.5px Georgia, "Times New Roman", serif';
          ctx.fillText(ent.label, x, y);

          ctx.fillStyle = '#7b636b';
          ctx.font = '600 15.5px "DM Sans", "Segoe UI", system-ui, sans-serif';
          ctx.textAlign = 'right';
          ctx.fillText(ent.value, x + maxW, y);
          ctx.textAlign = 'left';
          y += 22;

          if (ent.note && y <= PH - 104) {
            ctx.fillStyle = '#5a4950';
            ctx.font = '400 17.5px Georgia, "Times New Roman", serif';
            y = wrapEditorialText(ctx, ent.note, x, y, maxW, 23);
          }
          y += 6;
        }
      }

      drawMobileFolioNav(ctx, cfg.pageNum, cfg.totalPages);
    };

    const { tex, ctx } = makeCanvasTex((c) => drawLayout(c));
    queueBookImage(cfg.imageSrc, (img) => {
      drawLayout(ctx, img);
      tex.needsUpdate = true;
      onTextureReady?.(tex);
    });
    return tex;
  }

  function buildSingleCertificatePageTex(
    cert: CertificatePreviewItem | null,
    side: 'left' | 'right',
    folio: string,
    header?: { kicker: string; title: string },
    mobileFooter?: { pageNum: number; totalPages: number },
  ): THREE.Texture {
    let loadedImg: HTMLImageElement | null = null;
    const hotspots: PageCertHotspot[] = [];

    const drawLayout = (ctx: CanvasRenderingContext2D) => {
      drawPaperBase(ctx, side, mobileFooter ? undefined : folio, false);
      hotspots.length = 0;

      let zoneTop = 104;
      if (header) {
        const hx = 92;
        const hMaxW = PW - hx * 2;
        ctx.fillStyle = '#8b6f76';
        ctx.font = '600 17px "Segoe UI", system-ui, sans-serif';
        ctx.fillText(header.kicker, hx, 114);

        ctx.fillStyle = '#2d1f28';
        ctx.font = '700 42px Georgia, "Times New Roman", serif';
        ctx.fillText(header.title, hx, 160);

        ctx.fillStyle = 'rgba(116, 86, 98, 0.35)';
        ctx.fillRect(hx, 180, hMaxW, 1.5);
        zoneTop = 204;
      }

      const zoneBottom = 896;
      const maxW = PW - 168; // 600
      const maxH = zoneBottom - zoneTop;
      const pad = 12;

      const srcW = loadedImg?.naturalWidth ?? 1038;
      const srcH = loadedImg?.naturalHeight ?? 1244;
      const imgAspect = srcW / Math.max(1, srcH);

      const innerMaxW = maxW - pad * 2;
      const innerMaxH = maxH - pad * 2;
      let dw = innerMaxW;
      let dh = dw / imgAspect;
      if (dh > innerMaxH) {
        dh = innerMaxH;
        dw = dh * imgAspect;
      }

      const mw = dw + pad * 2;
      const mh = dh + pad * 2;
      const mx = (PW - mw) * 0.5;
      const my = zoneTop + (maxH - mh) * 0.5;

      // Archival white mat hugging the certificate cleanly
      ctx.save();
      ctx.shadowColor = 'rgba(54, 38, 30, 0.17)';
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 6;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(mx, my, mw, mh);
      ctx.restore();

      const ix = mx + pad;
      const iy = my + pad;

      if (loadedImg && loadedImg.naturalWidth > 0) {
        ctx.drawImage(loadedImg, ix, iy, dw, dh);
      } else {
        ctx.fillStyle = '#f3ece2';
        ctx.fillRect(ix, iy, dw, dh);
      }

      ctx.strokeStyle = 'rgba(62, 48, 42, 0.16)';
      ctx.lineWidth = 1;
      ctx.strokeRect(ix, iy, dw, dh);

      if (cert) {
        hotspots.push({ cert, x0: mx, y0: my, x1: mx + mw, y1: my + mh });
      }
      if (mobileFooter) {
        drawMobileFolioNav(ctx, mobileFooter.pageNum, mobileFooter.totalPages);
      }
    };

    const { tex, ctx } = makeCanvasTex((c) => drawLayout(c));
    pageHotspots.set(tex, hotspots);

    if (cert?.src) {
      queueBookImage(cert.src, (img) => {
        loadedImg = img;
        drawLayout(ctx);
        tex.needsUpdate = true;
        onTextureReady?.(tex);
      });
    }
    return tex;
  }

  function buildCertificateGalleryPageTex(
    certs: Array<CertificatePreviewItem | null>,
    side: 'left' | 'right',
    folio: string,
    mobileFooter?: { pageNum: number; totalPages: number },
  ): THREE.Texture {
    const slots: [CertificatePreviewItem | null, CertificatePreviewItem | null] = [
      certs[0] ?? null,
      certs[1] ?? null,
    ];
    const loadedImgs: [HTMLImageElement | null, HTMLImageElement | null] = [null, null];
    const hotspots: PageCertHotspot[] = [];

    const drawLayout = (ctx: CanvasRenderingContext2D) => {
      drawPaperBase(ctx, side, mobileFooter ? undefined : folio, false);
      hotspots.length = 0;

      // Two archival certificate image frames stacked cleanly per page (images only)
      const maxW = PW - 160; // 608
      const slotH = 386;
      const gap = 28;
      const startY = 94;
      const pad = 10;

      for (let i = 0; i < 2; i++) {
        const cert = slots[i];
        const loaded = loadedImgs[i];
        const slotY = startY + i * (slotH + gap);

        // If this page only has 1 certificate (odd count), leave the second slot clean cream paper
        if (!cert && i === 1 && slots[0]) {
          continue;
        }

        const innerMaxW = maxW - pad * 2;
        const innerMaxH = slotH - pad * 2;
        const imgAspect =
          loaded && loaded.naturalWidth > 0
            ? loaded.naturalWidth / loaded.naturalHeight
            : 4 / 3;

        let dw = innerMaxW;
        let dh = dw / imgAspect;
        if (dh > innerMaxH) {
          dh = innerMaxH;
          dw = dh * imgAspect;
        }

        const mw = dw + pad * 2;
        const mh = dh + pad * 2;
        const mx = (PW - mw) * 0.5;
        const my = slotY + (slotH - mh) * 0.5;

        // Archival white paper mat hugging each certificate cleanly
        ctx.save();
        ctx.shadowColor = 'rgba(54, 38, 30, 0.15)';
        ctx.shadowBlur = 16;
        ctx.shadowOffsetY = 5;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(mx, my, mw, mh);
        ctx.restore();

        const ix = mx + pad;
        const iy = my + pad;

        if (loaded && loaded.naturalWidth > 0) {
          ctx.drawImage(loaded, ix, iy, dw, dh);
        } else {
          ctx.fillStyle = '#f3ece2';
          ctx.fillRect(ix, iy, dw, dh);
        }

        ctx.strokeStyle = 'rgba(62, 48, 42, 0.16)';
        ctx.lineWidth = 1;
        ctx.strokeRect(ix, iy, dw, dh);

        if (cert) {
          hotspots.push({ cert, x0: mx, y0: my, x1: mx + mw, y1: my + mh });
        }
      }
      if (mobileFooter) {
        drawMobileFolioNav(ctx, mobileFooter.pageNum, mobileFooter.totalPages);
      }
    };

    const { tex, ctx } = makeCanvasTex((c) => drawLayout(c));
    pageHotspots.set(tex, hotspots);

    slots.forEach((cert, idx) => {
      if (!cert?.src) return;
      queueBookImage(cert.src, (img) => {
        loadedImgs[idx] = img;
        drawLayout(ctx);
        tex.needsUpdate = true;
        onTextureReady?.(tex);
      });
    });
    return tex;
  }

  function buildTextPageTex(cfg: {
    kicker: string;
    title: string;
    subtitle: string;
    paragraphs: string[];
    entries?: Array<{ label: string; value: string; note?: string }>;
    folio: string;
  }): THREE.Texture {
    const { tex } = makeCanvasTex((ctx) => {
      drawPaperBase(ctx, 'right', cfg.folio, false);

      const x = 104;
      const maxW = PW - 208;
      let y = 136;

      // Quiet editorial kicker
      ctx.fillStyle = '#8b6f76';
      ctx.font = '600 18px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(cfg.kicker, x, y);
      y += 48;

      // Main Serif Heading
      ctx.fillStyle = '#2d1f28';
      ctx.font = '700 44px Georgia, "Times New Roman", serif';
      ctx.fillText(cfg.title, x, y);
      y += 28;

      // Subtle Subtitle
      ctx.fillStyle = '#6f5c64';
      ctx.font = 'italic 21px Georgia, "Times New Roman", serif';
      ctx.fillText(cfg.subtitle, x, y + 6);
      y += 32;

      // Hairline divider
      ctx.fillStyle = 'rgba(116, 86, 98, 0.35)';
      ctx.fillRect(x, y, maxW, 1.5);
      y += 42;

      // Body paragraphs
      ctx.fillStyle = '#3d2f36';
      ctx.font = '400 23px Georgia, "Times New Roman", serif';
      for (const para of cfg.paragraphs) {
        y = wrapEditorialText(ctx, para, x, y, maxW, 35);
        y += 18;
      }

      // Structured editorial detail rows (zero pill capsules)
      if (cfg.entries && cfg.entries.length > 0) {
        y += 8;
        for (let i = 0; i < cfg.entries.length; i++) {
          const ent = cfg.entries[i];
          ctx.fillStyle = 'rgba(116, 86, 98, 0.2)';
          ctx.fillRect(x, y, maxW, 1);
          y += 28;

          ctx.fillStyle = '#2d1f28';
          ctx.font = '700 22px Georgia, "Times New Roman", serif';
          ctx.fillText(ent.label, x, y);

          ctx.fillStyle = '#7b636b';
          ctx.font = '500 18px "Segoe UI", system-ui, sans-serif';
          ctx.textAlign = 'right';
          ctx.fillText(ent.value, x + maxW, y);
          ctx.textAlign = 'left';
          y += 26;

          if (ent.note) {
            ctx.fillStyle = '#5a4950';
            ctx.font = '400 19px Georgia, "Times New Roman", serif';
            y = wrapEditorialText(ctx, ent.note, x, y, maxW, 27);
          }
          y += 12;
        }
      }
    });
    return tex;
  }

  function buildBlankPageTex(side: 'left' | 'right', folio?: string): THREE.Texture {
    const { tex } = makeCanvasTex((ctx) => {
      drawPaperBase(ctx, side, folio, true);
    });
    return tex;
  }

  const texCover = buildBookCoverTex();
  const edgeTex = buildProceduralPageEdgeTextures();

  // 1x1 warm-paper DataTexture (4 bytes) so USE_MAP compiles during shader warm-up while
  // skipping all 18 full-res inner page canvases (~56 MB) until idle or when the book opens.
  const paperPlaceholderTex = new THREE.DataTexture(
    new Uint8Array([251, 244, 236, 255]),
    1,
    1,
    THREE.RGBAFormat,
  );
  paperPlaceholderTex.colorSpace = THREE.SRGBColorSpace;
  paperPlaceholderTex.needsUpdate = true;
  disposableTextures.push(paperPlaceholderTex);

  // Spread 4+ (Certificates): Page 1 (Left) = Certificates title + 1 featured certificate;
  // following pages = images only, 2 certificates per page
  const certPages: Array<
    | {
        kind: 'single';
        cert: CertificatePreviewItem;
        header?: { kicker: string; title: string };
      }
    | { kind: 'pair'; certs: [CertificatePreviewItem | null, CertificatePreviewItem | null] }
  > = [
    {
      kind: 'single',
      cert: FEATURED_CERTIFICATE,
      header: { kicker: '04  ·  CREDENTIALS', title: 'Certificates' },
    },
  ];

  for (let i = 0; i < GALLERY_CERTIFICATES.length; i += 2) {
    certPages.push({
      kind: 'pair',
      certs: [GALLERY_CERTIFICATES[i] ?? null, GALLERY_CERTIFICATES[i + 1] ?? null],
    });
  }

  const certSpreadCount = Math.ceil(certPages.length / 2);
  const totalTurns = 3 + Math.floor(certPages.length / 2);
  const totalMobilePageCount = 3 + certPages.length;

  let baseRightTexCache: THREE.Texture | null = null;
  function getBaseRightTex(): THREE.Texture {
    if (!baseRightTexCache) {
      baseRightTexCache = buildBlankPageTex('right');
    }
    return baseRightTexCache;
  }

  interface DesktopPagesCache {
    flyleafLeft: THREE.Texture;
    pageTextures: Array<{ front: THREE.Texture; back: THREE.Texture }>;
  }
  const desktopStepBuilders: Array<() => THREE.Texture> = [
    // 0: flyleafLeft (Spread 1 Left)
    () =>
      buildPhotoPageTex(
        ABOUT_ME_PHOTO,
        'About Me',
        'Edrian C. Nieves  ·  Leon, Iloilo',
        '01',
        { orientation: 'portrait', focalY: 0.14 },
      ),
    // 1: texPage1Right (Spread 1 Right)
    () =>
      buildTextPageTex({
        kicker: '01  ·  ABOUT ME',
        title: 'About Me',
        subtitle: 'Edrian C. Nieves  ·  BSIT Student & Developer',
        paragraphs: [
          "Hi, I'm Edrian from Leon, Iloilo. I'm an IT student who enjoys building web and mobile apps, trying out game development, and figuring out how things work through hands-on coding.",
          'Most of what I know came from late-night school projects, fixing bugs with classmates, and turning our ideas into real working apps that people can actually use.',
        ],
        entries: [
          {
            label: 'What I Build',
            value: 'Web, Mobile & Games',
            note: 'Everyday apps and student projects using React, Flutter, Laravel, and Node.js.',
          },
          {
            label: 'Based In',
            value: 'Leon, Iloilo',
            note: 'Always learning new tools, testing ideas, and building one project at a time.',
          },
        ],
        folio: '01',
      }),
    // 2: texPage2Left (Spread 2 Left)
    () =>
      buildPhotoPageTex(
        GRADUATION_PHOTO,
        'Graduation Day',
        'Western Institute of Technology  ·  Class of 2026',
        '02',
        { orientation: 'portrait', focalY: 0.16 },
      ),
    // 3: texPage2Right (Spread 2 Right)
    () =>
      buildTextPageTex({
        kicker: '02  ·  EDUCATION',
        title: 'Graduated At',
        subtitle: 'Western Institute of Technology  ·  BSIT (2026)',
        paragraphs: [
          'I finished my Bachelor of Science in Information Technology at Western Institute of Technology and graduated with High Distinction in 2026.',
          'College was where I learned the basics of programming, databases, and teamwork — from our early coding exercises to building StudentFlow and our capstone game, CHEMQuest.',
        ],
        entries: [
          {
            label: 'School & Degree',
            value: 'BSIT  ·  WIT',
            note: 'Graduated with High Distinction at Western Institute of Technology.',
          },
          {
            label: 'College Highlights',
            value: 'Best Capstone',
            note: 'Won Best Capstone Project for CHEMQuest and built full-stack school projects.',
          },
        ],
        folio: '02',
      }),
    // 4: texPage3Left (Spread 3 Left)
    () =>
      buildPhotoPageTex(
        INTERNSHIP_PHOTO,
        'My Internship',
        'BILT Information Technology Solutions  ·  Villa, Iloilo',
        '03',
        { orientation: 'landscape' },
      ),
    // 5: texPage3Right (Spread 3 Right)
    () =>
      buildTextPageTex({
        kicker: '03  ·  INTERNSHIP',
        title: 'My Internship',
        subtitle: 'BILT Information Technology Solutions  ·  Dec 2025 – Mar 2026',
        paragraphs: [
          "I spent my internship as a Developer Intern at BILT Information Technology Solutions in Villa, Iloilo, experiencing what it's like to build software outside the classroom.",
          'I helped the team put together internal dashboards, turned Figma designs into responsive websites for clients, and learned how real projects are tested and maintained.',
        ],
        entries: [
          {
            label: 'Company',
            value: 'BILT IT Solutions',
            note: 'Developer Intern in Villa, Iloilo from December 2025 to March 2026.',
          },
          {
            label: 'What I Learned',
            value: 'Real Team Work',
            note: 'Building client pages, connecting backend data, and working closely with a team.',
          },
        ],
        folio: '03',
      }),
  ];

  for (let s = 0; s < certSpreadCount; s++) {
    const folio = String(4 + s).padStart(2, '0');
    const leftSpec = certPages[s * 2];
    const rightSpec = certPages[s * 2 + 1];

    desktopStepBuilders.push(() =>
      leftSpec.kind === 'single'
        ? buildSingleCertificatePageTex(leftSpec.cert, 'left', folio, leftSpec.header)
        : buildCertificateGalleryPageTex(leftSpec.certs, 'left', folio),
    );

    if (rightSpec) {
      desktopStepBuilders.push(() =>
        rightSpec.kind === 'single'
          ? buildSingleCertificatePageTex(rightSpec.cert, 'right', folio, rightSpec.header)
          : buildCertificateGalleryPageTex(rightSpec.certs, 'right', folio),
      );
      if (s === certSpreadCount - 1) {
        desktopStepBuilders.push(() =>
          buildBlankPageTex('left', String(4 + certSpreadCount).padStart(2, '0')),
        );
      }
    }
  }

  const desktopSlotTextures: Array<THREE.Texture | undefined> = new Array(desktopStepBuilders.length);
  let desktopNextSlot = 0;
  let desktopPagesCache: DesktopPagesCache | null = null;

  function buildDesktopSlot(idx: number): THREE.Texture {
    if (!desktopSlotTextures[idx]) {
      desktopSlotTextures[idx] = desktopStepBuilders[idx]();
    }
    return desktopSlotTextures[idx]!;
  }

  function warmNextDesktopPageSlot(): boolean {
    if (desktopPagesCache) return false;
    while (desktopNextSlot < desktopStepBuilders.length && desktopSlotTextures[desktopNextSlot]) {
      desktopNextSlot++;
    }
    if (desktopNextSlot >= desktopStepBuilders.length) {
      return false;
    }
    buildDesktopSlot(desktopNextSlot);
    desktopNextSlot++;
    while (desktopNextSlot < desktopStepBuilders.length && desktopSlotTextures[desktopNextSlot]) {
      desktopNextSlot++;
    }
    if (desktopNextSlot >= desktopStepBuilders.length) {
      getDesktopPages();
      return false;
    }
    return true;
  }

  function getDesktopPages(): DesktopPagesCache {
    if (desktopPagesCache) return desktopPagesCache;
    for (let i = 0; i < desktopStepBuilders.length; i++) {
      buildDesktopSlot(i);
    }

    const flyleafLeft = buildDesktopSlot(0);
    const pageTextures: Array<{ front: THREE.Texture; back: THREE.Texture }> = [
      { front: buildDesktopSlot(1), back: buildDesktopSlot(2) },
      { front: buildDesktopSlot(3), back: buildDesktopSlot(4) },
      { front: buildDesktopSlot(5), back: buildDesktopSlot(6) },
    ];

    let slotIdx = 6;
    for (let s = 0; s < certSpreadCount; s++) {
      const rightSpec = certPages[s * 2 + 1];
      if (!rightSpec) break;
      const rightTex = buildDesktopSlot(++slotIdx);
      const nextLeft = buildDesktopSlot(++slotIdx);
      pageTextures.push({ front: rightTex, back: nextLeft });
    }

    desktopPagesCache = { flyleafLeft, pageTextures };
    return desktopPagesCache;
  }

  // Lazy mobile-only single-page diary textures (rendered on LEFT page: image above, description below)
  // Desktop never builds or touches these textures.
  const mobileStepBuilders: Array<() => THREE.Texture> = [
    () =>
      buildMobileCombinedPageTex({
        imageSrc: ABOUT_ME_PHOTO,
        focalY: 0.14,
        kicker: '01  ·  ABOUT ME',
        title: 'About Me',
        subtitle: 'Edrian C. Nieves  ·  BSIT Student & Developer',
        paragraphs: [
          "Hi, I'm Edrian from Leon, Iloilo. I'm an IT student who enjoys building web and mobile apps, trying out game development, and figuring out how things work through hands-on coding.",
          'Most of what I know came from late-night school projects, fixing bugs with classmates, and turning our ideas into real working apps that people can actually use.',
        ],
        entries: [
          {
            label: 'What I Build',
            value: 'Web, Mobile & Games',
            note: 'Everyday apps and student projects using React, Flutter, Laravel, and Node.js.',
          },
          {
            label: 'Based In',
            value: 'Leon, Iloilo',
            note: 'Always learning new tools, testing ideas, and building one project at a time.',
          },
        ],
        pageNum: 1,
        totalPages: totalMobilePageCount,
      }),
    () =>
      buildMobileCombinedPageTex({
        imageSrc: GRADUATION_PHOTO,
        focalY: 0.16,
        kicker: '02  ·  EDUCATION',
        title: 'Graduated At',
        subtitle: 'Western Institute of Technology  ·  BSIT (2026)',
        paragraphs: [
          'I finished my Bachelor of Science in Information Technology at Western Institute of Technology and graduated with High Distinction in 2026.',
          'College was where I learned the basics of programming, databases, and teamwork — from our early coding exercises to building StudentFlow and our capstone game, CHEMQuest.',
        ],
        entries: [
          {
            label: 'School & Degree',
            value: 'BSIT  ·  WIT',
            note: 'Graduated with High Distinction at Western Institute of Technology.',
          },
          {
            label: 'College Highlights',
            value: 'Best Capstone',
            note: 'Won Best Capstone Project for CHEMQuest and built full-stack school projects.',
          },
        ],
        pageNum: 2,
        totalPages: totalMobilePageCount,
      }),
    () =>
      buildMobileCombinedPageTex({
        imageSrc: INTERNSHIP_PHOTO,
        focalY: 0.42,
        kicker: '03  ·  INTERNSHIP',
        title: 'My Internship',
        subtitle: 'BILT Information Technology Solutions  ·  Dec 2025 – Mar 2026',
        paragraphs: [
          "I spent my internship as a Developer Intern at BILT Information Technology Solutions in Villa, Iloilo, experiencing what it's like to build software outside the classroom.",
          'I helped the team put together internal dashboards, turned Figma designs into responsive websites for clients, and learned how real projects are tested and maintained.',
        ],
        entries: [
          {
            label: 'Company',
            value: 'BILT IT Solutions',
            note: 'Developer Intern in Villa, Iloilo from December 2025 to March 2026.',
          },
          {
            label: 'What I Learned',
            value: 'Real Team Work',
            note: 'Building client pages, connecting backend data, and working closely with a team.',
          },
        ],
        pageNum: 3,
        totalPages: totalMobilePageCount,
      }),
  ];

  for (let i = 0; i < certPages.length; i++) {
    const spec = certPages[i];
    const pageNum = 4 + i;
    const folio = String(pageNum).padStart(2, '0');
    const mobileFooter = { pageNum, totalPages: totalMobilePageCount };
    mobileStepBuilders.push(() =>
      spec.kind === 'single'
        ? buildSingleCertificatePageTex(spec.cert, 'left', folio, spec.header, mobileFooter)
        : buildCertificateGalleryPageTex(spec.certs, 'left', folio, mobileFooter),
    );
  }

  const mobileSlotTextures: Array<THREE.Texture | undefined> = new Array(mobileStepBuilders.length);
  let mobileNextSlot = 0;
  let mobilePagesCache: THREE.Texture[] | null = null;

  function buildMobileSlot(idx: number): THREE.Texture {
    if (!mobileSlotTextures[idx]) {
      mobileSlotTextures[idx] = mobileStepBuilders[idx]();
    }
    return mobileSlotTextures[idx]!;
  }

  function warmNextMobilePageSlot(): boolean {
    if (mobilePagesCache) return false;
    while (mobileNextSlot < mobileStepBuilders.length && mobileSlotTextures[mobileNextSlot]) {
      mobileNextSlot++;
    }
    if (mobileNextSlot >= mobileStepBuilders.length) {
      return false;
    }
    mobileSlotTextures[mobileNextSlot] = mobileStepBuilders[mobileNextSlot]();
    mobileNextSlot++;
    while (mobileNextSlot < mobileStepBuilders.length && mobileSlotTextures[mobileNextSlot]) {
      mobileNextSlot++;
    }
    if (mobileNextSlot >= mobileStepBuilders.length) {
      getMobilePages();
      return false;
    }
    return true;
  }

  function getMobilePages(): THREE.Texture[] {
    if (mobilePagesCache) return mobilePagesCache;
    const pages: THREE.Texture[] = new Array(mobileStepBuilders.length);
    for (let i = 0; i < mobileStepBuilders.length; i++) {
      if (!mobileSlotTextures[i]) {
        mobileSlotTextures[i] = mobileStepBuilders[i]();
      }
      pages[i] = mobileSlotTextures[i]!;
    }
    mobilePagesCache = pages;
    return pages;
  }

  function isMobileBookMode(): boolean {
    return Boolean(isMobileViewport?.());
  }

  const matCloth = new THREE.MeshStandardMaterial({
    color: linearHex(0x73447b),
    roughness: 0.78,
    metalness: 0.0,
  });
  matCloth.shadowSide = THREE.FrontSide;

  const matCover = new THREE.MeshStandardMaterial({
    map: texCover,
    roughness: 0.76,
    metalness: 0.0,
  });
  matCover.shadowSide = THREE.FrontSide;

  const matEndpaper = new THREE.MeshStandardMaterial({
    color: linearHex(0xfbf4ec),
    roughness: 0.9,
    metalness: 0.0,
  });
  matEndpaper.shadowSide = THREE.FrontSide;

  const matEdge = new THREE.MeshStandardMaterial({
    map: edgeTex.map,
    bumpMap: edgeTex.bumpMap,
    bumpScale: 0.0012,
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.0,
  });
  matEdge.shadowSide = THREE.FrontSide;

  const matLeftTop = new THREE.MeshStandardMaterial({
    map: paperPlaceholderTex,
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.0,
  });
  matLeftTop.shadowSide = THREE.FrontSide;

  const matRightTop = new THREE.MeshStandardMaterial({
    map: paperPlaceholderTex,
    roughness: 0.92,
    metalness: 0.0,
  });
  matRightTop.shadowSide = THREE.FrontSide;

  const matTurnFront = new THREE.MeshStandardMaterial({
    map: paperPlaceholderTex,
    roughness: 0.92,
    metalness: 0.0,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const matTurnBack = new THREE.MeshStandardMaterial({
    map: paperPlaceholderTex,
    roughness: 0.92,
    metalness: 0.0,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  disposableMaterials.push(
    matCloth,
    matCover,
    matEndpaper,
    matEdge,
    matLeftTop,
    matRightTop,
    matTurnFront,
    matTurnBack,
  );

  const bookGroup = new THREE.Group();
  const coverFrameScratch = { cx: 0, cy: 0, nx: 0, ny: 1 };

  function evalCoverFrame(s: number, openAmt: number, out = coverFrameScratch) {
    const theta = Math.PI * (1.0 - openAmt);
    if (s >= 0.0) {
      out.cx = s;
      out.cy = BOARD_T * 0.5;
      out.nx = 0.0;
      out.ny = 1.0;
      return out;
    }
    if (theta < 1e-4) {
      if (s >= -SPINE_ARC) {
        const u = -s / SPINE_ARC;
        const arch = 0.00045 * Math.sin(u * Math.PI);
        out.cx = s;
        out.cy = BOARD_T * 0.5 - arch;
        out.nx = 0.0;
        out.ny = 1.0;
        return out;
      }
      out.cx = s;
      out.cy = BOARD_T * 0.5;
      out.nx = 0.0;
      out.ny = 1.0;
      return out;
    }
    const R = SPINE_ARC / theta;
    if (s >= -SPINE_ARC) {
      const u = -s / SPINE_ARC;
      const a = u * theta;
      const sinA = Math.sin(a);
      const cosA = Math.cos(a);
      out.cx = -R * sinA;
      out.cy = BOARD_T * 0.5 + R * (1.0 - cosA);
      out.nx = sinA;
      out.ny = cosA;
      return out;
    } else {
      const d = -(s + SPINE_ARC);
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const cx1 = -R * sinT;
      const cy1 = BOARD_T * 0.5 + R * (1.0 - cosT);
      const tx = -cosT;
      const ty = sinT;
      out.cx = cx1 + d * tx;
      out.cy = cy1 + d * ty;
      out.nx = sinT;
      out.ny = cosT;
      return out;
    }
  }

  function evalThicknessProfile(s: number) {
    const hB = BOARD_T * 0.5;
    const hS = SPINE_T * 0.5;
    if (s <= 0.0 && s >= -SPINE_ARC) {
      const dEdge = Math.min(-s, s + SPINE_ARC);
      const blend = smoothstep(0.0, 0.003, dEdge);
      const h = hB * (1.0 - blend) + hS * blend;
      return { outOff: -h, inOff: h };
    }
    const d = s > 0.0 ? s : -(s + SPINE_ARC);
    let g = 0.0;
    if (Math.abs(d - GROOVE_W) < GROOVE_W) {
      const t = (d - GROOVE_W) / GROOVE_W;
      g = GROOVE_D * 0.5 * (1.0 + Math.cos(Math.PI * t));
    }
    return { outOff: -(hB - g), inOff: hB };
  }

  // 1. Single continuous welded beveled hardcover mesh
  const sFrontEnd = -(SPINE_ARC + W);
  const sBackEnd = W;
  const sRaw: number[] = [];
  [0.0, 0.0012, 0.0035, 0.0065, 0.025, 0.07, 0.115].forEach((x) => {
    sRaw.push(sFrontEnd + x);
  });
  for (let i = 0; i < 9; i++) {
    sRaw.push(-SPINE_ARC - 2.0 * GROOVE_W * (1.0 - i / 8.0));
  }
  for (let i = 1; i < 20; i++) {
    sRaw.push(-SPINE_ARC * (1.0 - i / 20.0));
  }
  for (let i = 0; i < 9; i++) {
    sRaw.push(2.0 * GROOVE_W * (i / 8.0));
  }
  [0.115, 0.07, 0.025, 0.0065, 0.0035, 0.0012, 0.0].forEach((x) => {
    sRaw.push(W - x);
  });

  const sPts: number[] = [];
  for (let i = 0; i < sRaw.length; i++) {
    if (sPts.length === 0 || Math.abs(sRaw[i] - sPts[sPts.length - 1]) > 1e-5) {
      sPts.push(sRaw[i]);
    }
  }
  const zHalf = D * 0.5;
  const zPts = [
    -zHalf,
    -zHalf + 0.0012,
    -zHalf + 0.0035,
    -zHalf + 0.0065,
    -zHalf * 0.5,
    0.0,
    zHalf * 0.5,
    zHalf - 0.0065,
    zHalf - 0.0035,
    zHalf - 0.0012,
    zHalf,
  ];
  const ns = sPts.length;
  const nz = zPts.length;

  function roundedSZ(i: number, j: number) {
    let s = sPts[i];
    let z = zPts[j];
    if (s < sFrontEnd + CORNER_R && Math.abs(z) > zHalf - CORNER_R) {
      const ds = sFrontEnd + CORNER_R - s;
      const dz = Math.abs(z) - (zHalf - CORNER_R);
      const rad = Math.hypot(ds, dz);
      if (rad > CORNER_R) {
        const sc = CORNER_R / rad;
        s = sFrontEnd + CORNER_R - ds * sc;
        z = Math.sign(z) * (zHalf - CORNER_R + dz * sc);
      }
    } else if (s > sBackEnd - CORNER_R && Math.abs(z) > zHalf - CORNER_R) {
      const ds = s - (sBackEnd - CORNER_R);
      const dz = Math.abs(z) - (zHalf - CORNER_R);
      const rad = Math.hypot(ds, dz);
      if (rad > CORNER_R) {
        const sc = CORNER_R / rad;
        s = sBackEnd - CORNER_R + ds * sc;
        z = Math.sign(z) * (zHalf - CORNER_R + dz * sc);
      }
    }
    return { s, z };
  }

  function edgeBevelFactor(s: number, z: number) {
    let dEdge: number;
    if (s < sFrontEnd + CORNER_R && Math.abs(z) > zHalf - CORNER_R) {
      dEdge = Math.max(
        0.0,
        CORNER_R - Math.hypot(sFrontEnd + CORNER_R - s, Math.abs(z) - (zHalf - CORNER_R)),
      );
    } else if (s > sBackEnd - CORNER_R && Math.abs(z) > zHalf - CORNER_R) {
      dEdge = Math.max(
        0.0,
        CORNER_R - Math.hypot(s - (sBackEnd - CORNER_R), Math.abs(z) - (zHalf - CORNER_R)),
      );
    } else {
      dEdge = Math.min(s - sFrontEnd, sBackEnd - s, zHalf - Math.abs(z));
    }
    if (dEdge >= BEVEL_R) return 1.0;
    const u = Math.max(0.0, dEdge / BEVEL_R);
    return Math.sqrt(Math.max(0.0, 1.0 - (1.0 - u) * (1.0 - u)));
  }

  const totalGrid = ns * nz;
  const coverMeta: Array<{ s: number; z: number; off: number }> = new Array(totalGrid * 2);
  const coverPos = new Float32Array(totalGrid * 2 * 3);
  const coverUV = new Float32Array(totalGrid * 2 * 2);

  for (let i = 0; i < ns; i++) {
    for (let j = 0; j < nz; j++) {
      const idxOut = i * nz + j;
      const idxIn = totalGrid + idxOut;
      const sz = roundedSZ(i, j);
      const tp = evalThicknessProfile(sz.s);
      const bf = edgeBevelFactor(sz.s, sz.z);
      const sc = 0.18 + 0.82 * bf;

      coverMeta[idxOut] = { s: sz.s, z: sz.z, off: tp.outOff * sc };
      coverMeta[idxIn] = { s: sz.s, z: sz.z, off: tp.inOff * sc };

      const uArt = Math.max(0.0, Math.min(1.0, (-SPINE_ARC - sz.s) / W));
      const vArt = Math.max(0.0, Math.min(1.0, 0.5 - sz.z / D));
      coverUV[idxOut * 2] = uArt;
      coverUV[idxOut * 2 + 1] = vArt;
      coverUV[idxIn * 2] = uArt;
      coverUV[idxIn * 2 + 1] = vArt;
    }
  }

  const idxCloth: number[] = [];
  const idxCoverArt: number[] = [];
  const idxEndpaper: number[] = [];
  function pushTri(arr: number[], a: number, b: number, c: number) {
    arr.push(a, b, c);
  }

  for (let i = 0; i < ns - 1; i++) {
    const sMid = 0.5 * (sPts[i] + sPts[i + 1]);
    const isFrontArtS = sMid < -SPINE_ARC - GROOVE_W * 1.45 && i >= 1;
    const isInnerS = i >= 1 && i <= ns - 3;
    for (let j = 0; j < nz - 1; j++) {
      const o00 = i * nz + j;
      const o10 = (i + 1) * nz + j;
      const o11 = (i + 1) * nz + (j + 1);
      const o01 = i * nz + (j + 1);
      const n00 = totalGrid + o00;
      const n10 = totalGrid + o10;
      const n11 = totalGrid + o11;
      const n01 = totalGrid + o01;

      const isRimZ = j === 0 || j === nz - 2;
      const outArr = isFrontArtS && !isRimZ ? idxCoverArt : idxCloth;
      pushTri(outArr, o00, o10, o11);
      pushTri(outArr, o00, o11, o01);

      const inArr = isInnerS && !isRimZ ? idxEndpaper : idxCloth;
      pushTri(inArr, n00, n01, n11);
      pushTri(inArr, n00, n11, n10);
    }
  }

  for (let i = 0; i < ns - 1; i++) {
    const o0 = i * nz;
    const o1 = (i + 1) * nz;
    const n0 = totalGrid + o0;
    const n1 = totalGrid + o1;
    pushTri(idxCloth, o0, n0, n1);
    pushTri(idxCloth, o0, n1, o1);

    const ot0 = i * nz + (nz - 1);
    const ot1 = (i + 1) * nz + (nz - 1);
    const nt0 = totalGrid + ot0;
    const nt1 = totalGrid + ot1;
    pushTri(idxCloth, ot0, ot1, nt1);
    pushTri(idxCloth, ot0, nt1, nt0);
  }
  for (let j = 0; j < nz - 1; j++) {
    const o0 = j;
    const o1 = j + 1;
    const n0 = totalGrid + o0;
    const n1 = totalGrid + o1;
    pushTri(idxCloth, o0, o1, n1);
    pushTri(idxCloth, o0, n1, n0);

    const ob0 = (ns - 1) * nz + j;
    const ob1 = (ns - 1) * nz + (j + 1);
    const nb0 = totalGrid + ob0;
    const nb1 = totalGrid + ob1;
    pushTri(idxCloth, ob0, nb0, nb1);
    pushTri(idxCloth, ob0, nb1, ob1);
  }

  const coverGeo = new THREE.BufferGeometry();
  coverGeo.setAttribute('position', new THREE.BufferAttribute(coverPos, 3));
  coverGeo.setAttribute('uv', new THREE.BufferAttribute(coverUV, 2));
  coverGeo.setIndex(idxCloth.concat(idxCoverArt, idxEndpaper));
  coverGeo.addGroup(0, idxCloth.length, 0);
  coverGeo.addGroup(idxCloth.length, idxCoverArt.length, 1);
  coverGeo.addGroup(idxCloth.length + idxCoverArt.length, idxEndpaper.length, 2);
  // Preallocate conservative static bounding sphere and local bounding box covering closed + open states
  // so 60fps open/close frames skip O(N) computeBoundingSphere() scans and raycasting works across both pages.
  const bookStaticRadius = W * 1.35 + D * 0.65;
  const bookStaticLocalBox = new THREE.Box3(
    new THREE.Vector3(-(W + 0.04), -0.03, -(D * 0.5 + 0.03)),
    new THREE.Vector3(W + 0.04, W + 0.06, D * 0.5 + 0.03),
  );
  coverGeo.boundingSphere = new THREE.Sphere(
    new THREE.Vector3(0, W * 0.25, 0),
    bookStaticRadius,
  );
  coverGeo.boundingBox = bookStaticLocalBox.clone();
  disposableGeometries.push(coverGeo);

  const coverMesh = new THREE.Mesh(coverGeo, [matCloth, matCover, matEndpaper]);
  bookGroup.add(coverMesh);

  function updateCoverMesh(openAmt: number) {
    const pos = coverGeo.attributes.position as THREE.BufferAttribute;
    let lastS = Number.NaN;
    for (let i = 0; i < coverMeta.length; i++) {
      const vm = coverMeta[i];
      if (vm.s !== lastS) {
        evalCoverFrame(vm.s, openAmt, coverFrameScratch);
        lastS = vm.s;
      }
      pos.setXYZ(
        i,
        coverFrameScratch.cx + coverFrameScratch.nx * vm.off,
        coverFrameScratch.cy + coverFrameScratch.ny * vm.off,
        vm.z,
      );
    }
    pos.needsUpdate = true;
    coverGeo.computeVertexNormals();
  }

  // 2. Sculpted multi-layer gull-wing page blocks
  function gullWingY(u: number, hStack: number, openAmt: number) {
    const yFlat = BOARD_T + hStack;
    const dip = -hStack * 0.78 * Math.pow(1.0 - u, 3.6) * openAmt;
    const arch = 0.0076 * Math.sin(Math.pow(u, 0.62) * Math.PI) * openAmt;
    return yFlat + dip + arch;
  }

  const NU = 24;
  const NV = 6;
  const lutU = new Float32Array(NU + 1);
  const lutOneMinusU3 = new Float32Array(NU + 1);
  const lutDipU = new Float32Array(NU + 1);
  const lutArchU = new Float32Array(NU + 1);
  for (let iu = 0; iu <= NU; iu++) {
    const u = iu / NU;
    lutU[iu] = u;
    const om = 1.0 - u;
    lutOneMinusU3[iu] = om * om * om;
    lutDipU[iu] = Math.pow(om, 3.6);
    lutArchU[iu] = 0.0076 * Math.sin(Math.pow(u, 0.62) * Math.PI);
  }
  const lutV = new Float32Array(NV + 1);
  const lutSinVP = new Float32Array(NV + 1);
  for (let iv = 0; iv <= NV; iv++) {
    const v = iv / NV;
    lutV[iv] = v;
    lutSinVP[iv] = Math.sin(v * Math.PI);
  }
  interface PageVertMeta {
    iu: number;
    iv: number;
    zSign: number;
  }

  const gridCols = NV + 1;
  const gridSize = (NU + 1) * gridCols;
  const scratchX = new Float32Array(gridSize);
  const scratchY = new Float32Array(gridSize);

  function makePageHalfMesh(signX: number, topMat: THREE.MeshStandardMaterial) {
    const geo = new THREE.BufferGeometry();
    const meta: PageVertMeta[] = [];
    const uvArr: number[] = [];
    const indexArr: number[] = [];

    function addQuadVert(vMeta: PageVertMeta, uv: [number, number]): number {
      const idx = meta.length;
      meta.push(vMeta);
      uvArr.push(uv[0], uv[1]);
      return idx;
    }

    function pQ(
      a: PageVertMeta,
      b: PageVertMeta,
      c: PageVertMeta,
      d: PageVertMeta,
      ua: [number, number],
      ub: [number, number],
      uc: [number, number],
      ud: [number, number],
    ) {
      const ia = addQuadVert(a, ua);
      const ib = addQuadVert(b, ub);
      const ic = addQuadVert(c, uc);
      const id = addQuadVert(d, ud);
      indexArr.push(ia, ib, ic, ia, ic, id);
    }

    for (let iu = 0; iu < NU; iu++) {
      const u0 = iu / NU;
      const u1 = (iu + 1) / NU;
      for (let iv = 0; iv < NV; iv++) {
        const v0 = iv / NV;
        const v1 = (iv + 1) / NV;
        const f00 = { iu, iv, zSign: +1 };
        const f10 = { iu: iu + 1, iv, zSign: +1 };
        const f11 = { iu: iu + 1, iv: iv + 1, zSign: +1 };
        const f01 = { iu, iv: iv + 1, zSign: +1 };
        const b00 = { iu, iv, zSign: -1 };
        const b10 = { iu: iu + 1, iv, zSign: -1 };
        const b11 = { iu: iu + 1, iv: iv + 1, zSign: -1 };
        const b01 = { iu, iv: iv + 1, zSign: -1 };
        if (signX > 0) {
          pQ(f00, f10, f11, f01, [u0, v0], [u1, v0], [u1, v1], [u0, v1]);
          pQ(b10, b00, b01, b11, [u1, v0], [u0, v0], [u0, v1], [u1, v1]);
        } else {
          pQ(f10, f00, f01, f11, [u1, v0], [u0, v0], [u0, v1], [u1, v1]);
          pQ(b00, b10, b11, b01, [u0, v0], [u1, v0], [u1, v1], [u0, v1]);
        }
      }
    }

    for (let iv = 0; iv < NV; iv++) {
      const v0 = iv / NV;
      const v1 = (iv + 1) / NV;
      const f0 = { iu: NU, iv, zSign: +1 };
      const b0 = { iu: NU, iv, zSign: -1 };
      const b1 = { iu: NU, iv: iv + 1, zSign: -1 };
      const f1 = { iu: NU, iv: iv + 1, zSign: +1 };
      if (signX > 0) {
        pQ(f0, b0, b1, f1, [0, v0], [1, v0], [1, v1], [0, v1]);
      } else {
        pQ(b0, f0, f1, b1, [0, v0], [1, v0], [1, v1], [0, v1]);
      }
    }

    const edgeIndexCount = indexArr.length;

    for (let iu = 0; iu < NU; iu++) {
      const u0 = iu / NU;
      const u1 = (iu + 1) / NU;
      const topU0 = signX > 0 ? u0 : 1.0 - u0;
      const topU1 = signX > 0 ? u1 : 1.0 - u1;
      const a = { iu, iv: NV, zSign: -1 };
      const b = { iu, iv: NV, zSign: +1 };
      const c = { iu: iu + 1, iv: NV, zSign: +1 };
      const d = { iu: iu + 1, iv: NV, zSign: -1 };
      if (signX > 0) {
        pQ(a, b, c, d, [topU0, 1], [topU0, 0], [topU1, 0], [topU1, 1]);
      } else {
        pQ(a, d, c, b, [topU0, 1], [topU1, 1], [topU1, 0], [topU0, 0]);
      }
    }

    const topIndexCount = indexArr.length - edgeIndexCount;
    geo.addGroup(0, edgeIndexCount, 0);
    geo.addGroup(edgeIndexCount, topIndexCount, 1);

    const posArr = new Float32Array(meta.length * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
    geo.setIndex(new THREE.BufferAttribute(new Uint16Array(indexArr), 1));
    geo.boundingSphere = new THREE.Sphere(
      new THREE.Vector3(0, W * 0.25, 0),
      bookStaticRadius,
    );
    geo.boundingBox = bookStaticLocalBox.clone();
    disposableGeometries.push(geo);

    const mesh = new THREE.Mesh(geo, [matEdge, topMat]);
    bookGroup.add(mesh);

    function updateHalf(openAmt: number, hStack: number) {
      const gx = -SPINE_ARC * 0.5 * openAmt;
      const frMid = evalCoverFrame(-SPINE_ARC * 0.5, openAmt, coverFrameScratch);
      const ySpineFloor = Math.max(BOARD_T * 0.6, frMid.cy + SPINE_T * 0.45);

      const theta = Math.PI * (1.0 - openAmt);
      const txL = -Math.cos(theta);
      const tyL = Math.sin(theta);
      const nxL = Math.sin(theta);
      const nyL = Math.cos(theta);
      const frHinge = evalCoverFrame(-SPINE_ARC, openAmt, coverFrameScratch);
      const xRootL = frHinge.cx * (1.0 - openAmt) + gx * openAmt;
      const yRootL = frHinge.cy * (1.0 - openAmt) + BOARD_T * 0.5 * openAmt;

      const effWR = W - OVERHANG - gx;
      const effWL = W - OVERHANG + SPINE_ARC * 0.5 * openAmt;
      const halfPageD = PAGE_D * 0.5;
      const hollowScale = 0.0011 * (1.0 - openAmt * 0.5);
      const fanScale = 0.001 * openAmt;
      const dipScale = hStack * 0.78 * openAmt;
      const spineFloorDelta = (ySpineFloor - BOARD_T) * openAmt;
      const yFlat = BOARD_T + hStack;

      // Compute unique (iu, iv) grid coordinates once (175 points instead of 1,908 redundant vertices)
      for (let iu = 0; iu <= NU; iu++) {
        const u = lutU[iu];
        const yWing = yFlat - dipScale * lutDipU[iu] + lutArchU[iu] * openAmt;
        const yBotOff = spineFloorDelta * lutOneMinusU3[iu];
        const rowBase = iu * gridCols;
        if (signX > 0) {
          const yBot = BOARD_T + yBotOff;
          const dy = yWing - yBot;
          for (let iv = 0; iv <= NV; iv++) {
            const v = lutV[iv];
            const hollow = hollowScale * lutSinVP[iv];
            const fanPull = fanScale * v;
            scratchX[rowBase + iv] = gx + (u * effWR - u * (hollow + fanPull));
            scratchY[rowBase + iv] = yBot + dy * v;
          }
        } else {
          const yTopRel = (yWing - BOARD_T) * openAmt + hStack * (1.0 - openAmt);
          const dyRel = yTopRel - yBotOff;
          for (let iv = 0; iv <= NV; iv++) {
            const v = lutV[iv];
            const hollow = hollowScale * lutSinVP[iv];
            const fanPull = fanScale * v;
            const dAlong = u * effWL - u * (hollow + fanPull);
            const hOff = BOARD_T * 0.5 + (yBotOff + dyRel * v);
            scratchX[rowBase + iv] = xRootL + dAlong * txL + hOff * nxL;
            scratchY[rowBase + iv] = yRootL + dAlong * tyL + hOff * nyL;
          }
        }
      }

      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < meta.length; i++) {
        const mv = meta[i];
        const gIdx = mv.iu * gridCols + mv.iv;
        pos.setXYZ(i, scratchX[gIdx], scratchY[gIdx], mv.zSign * halfPageD);
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
    }

    return { mesh, updateHalf };
  }

  const rightHalf = makePageHalfMesh(+1, matRightTop);
  const leftHalf = makePageHalfMesh(-1, matLeftTop);

  // 3. 28x10-segment flexible rolling turning sheet (arc-length integrated & perspective-compensated)
  const TURN_SEGS_U = 28;
  const TURN_SEGS_V = 10;
  const turnGeoF = new THREE.PlaneGeometry(PAGE_W, PAGE_D, TURN_SEGS_U, TURN_SEGS_V);
  turnGeoF.rotateX(-Math.PI * 0.5);
  turnGeoF.translate(PAGE_W * 0.5, 0, 0);

  const turnGeoB = new THREE.PlaneGeometry(PAGE_W, PAGE_D, TURN_SEGS_U, TURN_SEGS_V);
  turnGeoB.rotateX(Math.PI * 0.5);
  turnGeoB.translate(PAGE_W * 0.5, 0, 0);
  const uvB = turnGeoB.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uvB.count; i++) {
    uvB.setX(i, 1.0 - uvB.getX(i));
    uvB.setY(i, 1.0 - uvB.getY(i));
  }
  uvB.needsUpdate = true;
  disposableGeometries.push(turnGeoF, turnGeoB);

  const turnMeshF = new THREE.Mesh(turnGeoF, matTurnFront);
  const turnMeshB = new THREE.Mesh(turnGeoB, matTurnBack);
  // Precompute a conservative static bounding sphere covering the full page-turn arc
  // so 60fps flip frames avoid scanning all vertices twice per frame.
  const turnConservativeRadius = W * 1.35 + D * 0.65;
  turnGeoF.boundingSphere = new THREE.Sphere(
    new THREE.Vector3(0, W * 0.25, 0),
    turnConservativeRadius,
  );
  turnGeoB.boundingSphere = new THREE.Sphere(
    new THREE.Vector3(0, W * 0.25, 0),
    turnConservativeRadius,
  );
  const turnGroup = new THREE.Group();
  turnGroup.add(turnMeshF);
  turnGroup.add(turnMeshB);
  turnGroup.visible = false;
  bookGroup.add(turnGroup);

  const rowArcX = new Float32Array(TURN_SEGS_U + 1);
  const rowArcLift = new Float32Array(TURN_SEGS_U + 1);
  const rowTheta = new Float32Array(TURN_SEGS_U + 1);
  const turnUMidPow = new Float32Array(TURN_SEGS_U + 1);
  const turnCurlWave = new Float32Array(TURN_SEGS_U + 1);
  for (let col = 0; col <= TURN_SEGS_U; col++) {
    if (col > 0) {
      turnUMidPow[col] = Math.pow((col - 0.5) / TURN_SEGS_U, 0.85);
    }
    turnCurlWave[col] = Math.sin((col / TURN_SEGS_U) * Math.PI) * 0.0042;
  }

  const MOBILE_TURN_EDGE_T = 0.34;

  function easeMobilePageTurn(u: number): number {
    const c = Math.max(0.0, Math.min(1.0, u));
    const outCurve = 1.0 - Math.pow(1.0 - c, 2.75);
    const sineCurve = 0.5 * (1.0 - Math.cos(Math.PI * c));
    return 0.55 * outCurve + 0.45 * sineCurve;
  }

  function updateTurningSheet(
    tTurn: number,
    openAmt: number,
    hRight: number,
    hLeft: number,
    dir = 1,
    mobileStyle = false,
  ) {
    const gx = -SPINE_ARC * 0.5 * openAmt;
    const effWR = W - OVERHANG - gx - 0.001 * openAmt;
    const effWL = W - OVERHANG + SPINE_ARC * 0.5 * openAmt - 0.001 * openAmt;
    const env = Math.sin(tTurn * Math.PI);
    const bArc = smoothstep(0.0, 0.12, tTurn) * smoothstep(1.0, 0.88, tTurn);
    const clearOff = 0.00014 + 0.0007 * bArc;
    // Distance from overhead bookOpen camera (ty + 0.228) to open page plane (ty + 0.014)
    const camDist = mobileStyle
      ? Math.max(0.2, camera.position.y - (bookGroup.position.y + 0.014))
      : 0.214;
    const diagAmp = mobileStyle ? 0.115 : 0.075;
    const bendAmp = mobileStyle ? 0.4 : 0.36;
    const archScale = mobileStyle ? 0.21 : 0.25;

    function writeSheet(geo: THREE.PlaneGeometry, nOff: number) {
      const isFront = geo === turnGeoF;
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const cols = TURN_SEGS_U + 1;

      for (let row = 0; row <= TURN_SEGS_V; row++) {
        // vFrac = 0 at top head of book (z = -PAGE_D/2), 1 at bottom tail of book (z = +PAGE_D/2)
        const vFrac = isFront ? row / TURN_SEGS_V : 1.0 - row / TURN_SEGS_V;
        const zBase = (-0.5 + vFrac) * PAGE_D;

        // Subtle diagonal thumb-lead curl: bottom edge leads the turn slightly
        const diagSkew = diagAmp * env * (vFrac - 0.45);
        const tRow = Math.max(0.0, Math.min(1.0, tTurn + (dir >= 0 ? diagSkew : -diagSkew)));
        const rowEnv = Math.sin(tRow * Math.PI);
        const ds = (effWR * (1.0 - tRow) + effWL * tRow) / TURN_SEGS_U;

        rowArcX[0] = gx;
        rowArcLift[0] = 0.0;

        for (let col = 1; col <= TURN_SEGS_U; col++) {
          const uMidPow = turnUMidPow[col];
          // Smooth S-curve rolling bend wave along u so the sheet rolls across instead of swinging like a rigid plank
          const bendLead =
            dir >= 0
              ? (0.48 - uMidPow) * bendAmp * rowEnv
              : (uMidPow - 0.48) * bendAmp * rowEnv;
          const uProg = smoothstep(0.0, 1.0, Math.max(0.0, Math.min(1.0, tRow + bendLead)));
          const theta = uProg * Math.PI;
          rowTheta[col] = theta;

          rowArcX[col] = rowArcX[col - 1] + Math.cos(theta) * ds;
          // Low-profile flexible paper arch (peaks ~2.6cm above the spread)
          rowArcLift[col] = rowArcLift[col - 1] + Math.sin(theta) * ds * archScale;
        }
        rowTheta[0] = rowTheta[1];

        for (let col = 0; col <= TURN_SEGS_U; col++) {
          const arcX = rowArcX[col];
          const curlWave = turnCurlWave[col] * rowEnv;
          const totalLift = Math.max(0.0, rowArcLift[col] + curlWave);

          const yUnderlying =
            arcX >= gx
              ? gullWingY(Math.min(1.0, (arcX - gx) / Math.max(effWR, 1e-4)), hRight, openAmt)
              : gullWingY(Math.min(1.0, (gx - arcX) / Math.max(effWL, 1e-4)), hLeft, openAmt);
          const y = yUnderlying + clearOff + totalLift;

          // Compensate horizontal & vertical coordinates for height lift toward the close overhead camera
          // so the turning page never magnifies/balloons in perspective while mid-air
          const perspComp = Math.max(0.78, (camDist - totalLift * 0.96) / camDist);
          const compX = gx + (arcX - gx) * perspComp;
          const compZ = zBase * perspComp;

          const theta = rowTheta[col];
          const nxS = -Math.sin(theta);
          const nyS = Math.cos(theta);

          const idx = row * cols + col;
          pos.setXYZ(idx, compX + nxS * nOff, y + nyS * nOff, compZ);
        }
      }

      pos.needsUpdate = true;
      geo.computeVertexNormals();
    }

    const sep = 0.00006 + 0.00018 * bArc;
    writeSheet(turnGeoF, +sep);
    writeSheet(turnGeoB, -sep);
  }

  const clickableMeshes: THREE.Mesh[] = [];
  bookGroup.traverse((m) => {
    if ((m as THREE.Mesh).isMesh) {
      const mesh = m as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (mesh !== turnMeshF && mesh !== turnMeshB) {
        clickableMeshes.push(mesh);
      }
      const isArr = Array.isArray(mesh.material);
      const lm = isArr ? (mesh.material as THREE.Material[]) : [mesh.material as THREE.Material];
      const nm = lm.map(() => normalMatFront);
      meshEntries.push({ mesh, isArray: isArr, litMats: lm, normalMats: nm });
    }
  });

  bookGroup.position.set(tablePos.x - 0.052, tablePos.y + 0.0002, tablePos.z);
  bookGroup.rotation.y = 0.0;
  scene.add(bookGroup);

  function applySpreadTextures(spreadIdx: number) {
    const baseRightTex = getBaseRightTex();
    if (isMobileBookMode()) {
      const idx = getMobileSpreadSlotIndex(spreadIdx, mobileStepBuilders.length);
      const nextLeft = buildMobileSlot(idx);
      if (matLeftTop.map !== nextLeft) {
        matLeftTop.map = nextLeft;
      }
      matLeftTop.color.setHex(0xffffff);

      if (matRightTop.map !== baseRightTex) {
        matRightTop.map = baseRightTex;
      }
      return;
    }

    const slots = getDesktopSpreadSlotIndices(spreadIdx, totalTurns);
    const nextLeft = buildDesktopSlot(slots.leftSlot);
    if (matLeftTop.map !== nextLeft) {
      matLeftTop.map = nextLeft;
    }
    matLeftTop.color.setHex(0xffffff);

    const nextRight = slots.rightSlot === null ? baseRightTex : buildDesktopSlot(slots.rightSlot);
    if (matRightTop.map !== nextRight) {
      matRightTop.map = nextRight;
    }
  }

  let stage = 0; // 0=closed, 1=open(p1), 2=p2-3, 3=p4-5, 4=p6-7, 5=p8-fin
  let openProgress = 0;
  let turnActive = false;
  let turnDir = 1;
  let turnProgress = 0;
  let turnPageIdx = 0;
  let turnIsMobile = false;
  let mobileTurnU = 0;

  // Initialize closed state immediately
  updateCoverMesh(0.0);
  rightHalf.updateHalf(0.0, INNER_H);
  leftHalf.updateHalf(0.0, 0.0);
  leftHalf.mesh.visible = false;
  bookGroup.updateMatrixWorld(true);
  bookGroup.traverse((obj) => {
    obj.matrixAutoUpdate = false;
  });

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const localPt = new THREE.Vector3();
  const bookBoundsBox = new THREE.Box3(
    new THREE.Vector3(
      bookGroup.position.x - (W + 0.03),
      bookGroup.position.y - 0.02,
      bookGroup.position.z - (D * 0.5 + 0.03),
    ),
    new THREE.Vector3(
      bookGroup.position.x + (W + 0.03),
      bookGroup.position.y + (W + 0.06),
      bookGroup.position.z + (D * 0.5 + 0.03),
    ),
  );

  const pageSurfaceMeshes: THREE.Mesh[] = [leftHalf.mesh, rightHalf.mesh];

  function hitTest(clientX: number, clientY: number): THREE.Intersection | null {
    const vp = getViewportSize?.();
    const left = vp?.left ?? 0;
    const top = vp?.top ?? 0;
    const w = vp?.width || domElement.clientWidth || window.innerWidth || 1;
    const h = vp?.height || domElement.clientHeight || window.innerHeight || 1;
    pointer.x = ((clientX - left) / w) * 2 - 1;
    pointer.y = -((clientY - top) / h) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    if (!raycaster.ray.intersectsBox(bookBoundsBox)) return null;
    const hits = raycaster.intersectObjects(clickableMeshes, false);
    return hits.length > 0 ? hits[0] : null;
  }

  function hitCertificate(clientX: number, clientY: number): CertificatePreviewItem | null {
    if (stage < 1 || turnActive || openProgress < 0.9) return null;
    const vp = getViewportSize?.();
    const left = vp?.left ?? 0;
    const top = vp?.top ?? 0;
    const w = vp?.width || domElement.clientWidth || window.innerWidth || 1;
    const h = vp?.height || domElement.clientHeight || window.innerHeight || 1;
    pointer.x = ((clientX - left) / w) * 2 - 1;
    pointer.y = -((clientY - top) / h) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    if (!raycaster.ray.intersectsBox(bookBoundsBox)) return null;
    const hits = raycaster.intersectObjects(pageSurfaceMeshes, false);
    if (hits.length === 0) return null;
    const hit = hits[0];
    if (!hit.uv || hit.face?.materialIndex !== 1) return null;

    const tex = hit.object === leftHalf.mesh ? matLeftTop.map : matRightTop.map;
    if (!tex) return null;
    const spots = pageHotspots.get(tex);
    if (!spots || spots.length === 0) return null;

    const cx = hit.uv.x * PW;
    const cy = (1.0 - hit.uv.y) * PH;
    const pad = 8;
    for (const spot of spots) {
      if (cx >= spot.x0 - pad && cx <= spot.x1 + pad && cy >= spot.y0 - pad && cy <= spot.y1 + pad) {
        return spot.cert;
      }
    }
    return null;
  }

  function getPageState(): BookPageState {
    return {
      page: stage,
      totalPages: isMobileBookMode() ? totalMobilePageCount : totalTurns + 1,
    };
  }

  let lastEmittedPage = -1;
  let lastEmittedTotalPages = -1;

  function emitPageState() {
    if (!onPageChange) return;
    const next = getPageState();
    if (next.page === lastEmittedPage && next.totalPages === lastEmittedTotalPages) {
      return;
    }
    lastEmittedPage = next.page;
    lastEmittedTotalPages = next.totalPages;
    onPageChange(next);
  }

  function startMobilePageTurn(direction: 'next' | 'prev', closeOnBounds = true): boolean {
    if (stage < 1 || turnActive || !isMobileBookMode()) return false;
    const totalMobileCount = mobileStepBuilders.length;
    const baseRightTex = getBaseRightTex();
    const mobileTurns = Math.max(1, totalMobileCount - 1);

    if (direction === 'prev') {
      if (stage <= 1) {
        if (!closeOnBounds) return false;
        stage = 0;
        onZoomClosed();
        emitPageState();
        return true;
      }
      const curIdx = stage - 1;
      const prevIdx = stage - 2;
      stage -= 1;
      turnActive = true;
      bedroomAudio.playPageFlip();
      turnIsMobile = true;
      turnDir = -1;
      turnProgress = 1.0;
      mobileTurnU = 0.0;
      turnPageIdx = prevIdx;
      matTurnFront.map = baseRightTex;
      matTurnBack.map = buildMobileSlot(curIdx);

      matLeftTop.map = buildMobileSlot(prevIdx);
      matLeftTop.color.setHex(0xffffff);
      matRightTop.map = baseRightTex;

      const oa = easeInOutCubic(openProgress);
      const ls = 0.34 + 0.32 * (curIdx / mobileTurns);
      updateTurningSheet(1.0, oa, INNER_H * (1.0 - ls), INNER_H * ls, -1, true);
      turnGroup.visible = true;
      emitPageState();
      return true;
    }

    if (stage >= totalMobileCount) {
      if (!closeOnBounds) return false;
      stage = 0;
      onZoomClosed();
      emitPageState();
      return true;
    }

    const curIdx = stage - 1;
    const nextIdx = stage;
    stage += 1;
    turnActive = true;
    bedroomAudio.playPageFlip();
    turnIsMobile = true;
    turnDir = 1;
    turnProgress = MOBILE_TURN_EDGE_T;
    mobileTurnU = 0.0;
    turnPageIdx = curIdx;
    matTurnFront.map = baseRightTex;
    matTurnBack.map = buildMobileSlot(nextIdx);

    matLeftTop.map = buildMobileSlot(curIdx);
    matLeftTop.color.setHex(0xffffff);
    matRightTop.map = baseRightTex;

    const oa = easeInOutCubic(openProgress);
    const ls = 0.34 + 0.32 * (curIdx / mobileTurns);
    updateTurningSheet(MOBILE_TURN_EDGE_T, oa, INNER_H * (1.0 - ls), INNER_H * ls, 1, true);
    turnGroup.visible = true;
    emitPageState();
    return true;
  }

  function startDesktopPageTurn(direction: 'next' | 'prev', closeOnBounds = true): boolean {
    if (stage < 1 || turnActive || isMobileBookMode()) return false;
    const turnSlots = getDesktopTurnSlotIndices(stage, direction, totalTurns);
    if (!turnSlots) {
      if (!closeOnBounds) return false;
      stage = 0;
      onZoomClosed();
      emitPageState();
      return true;
    }

    const { pIdx, nextStage, turnFrontSlot, turnBackSlot, underlyingLeftSlot, applySpreadAfter } =
      turnSlots;

    stage = nextStage;
    turnActive = true;
    bedroomAudio.playPageFlip();
    turnIsMobile = false;
    turnDir = direction === 'prev' ? -1 : 1;
    turnProgress = direction === 'prev' ? 1.0 : 0.0;
    turnPageIdx = pIdx;
    matTurnFront.map = buildDesktopSlot(turnFrontSlot);
    matTurnBack.map = buildDesktopSlot(turnBackSlot);

    if (applySpreadAfter) {
      applySpreadTextures(stage);
    }

    matLeftTop.map = buildDesktopSlot(underlyingLeftSlot);
    matLeftTop.color.setHex(0xffffff);

    const oa = easeInOutCubic(openProgress);
    const ls = 0.34 + 0.32 * ((direction === 'prev' ? pIdx + 1 : pIdx) / totalTurns);
    updateTurningSheet(
      direction === 'prev' ? 1.0 : 0.0,
      oa,
      INNER_H * (1.0 - ls),
      INNER_H * ls,
      turnDir,
      false,
    );
    turnGroup.visible = true;
    emitPageState();
    return true;
  }

  function handlePointerUp(clientX: number, clientY: number): boolean {
    const hit = hitTest(clientX, clientY);
    if (!hit || turnActive) return false;

    if (stage === 0) {
      ensureBookImagesLoaded();
      stage = 1;
      bedroomAudio.playBookOpen();
      applySpreadTextures(1);
      onZoomOpen();
      emitPageState();
      return true;
    }

    const clickedCert = hitCertificate(clientX, clientY);
    if (clickedCert) {
      onSelectCertificate?.(clickedCert, ALL_CERTIFICATES);
      return true;
    }

    localPt.copy(hit.point);
    bookGroup.worldToLocal(localPt);
    const gxMid = -SPINE_ARC * 0.5;

    if (isMobileBookMode()) {
      const effWL = W - OVERHANG + SPINE_ARC * 0.5;
      const leftMinX = gxMid - effWL;
      const fracX = (localPt.x - leftMinX) / Math.max(1e-4, effWL);
      return startMobilePageTurn(fracX < 0.36 ? 'prev' : 'next', true);
    }

    return startDesktopPageTurn(localPt.x < gxMid ? 'prev' : 'next', true);
  }

  return {
    group: bookGroup,
    openFromHud() {
      ensureBookImagesLoaded();
      if (stage === 0) {
        stage = 1;
        bedroomAudio.playBookOpen();
        applySpreadTextures(1);
        emitPageState();
      }
    },
    closeFromHud() {
      if (stage !== 0) {
        stage = 0;
        turnActive = false;
        turnIsMobile = false;
        turnGroup.visible = false;
        matLeftTop.color.setHex(0xffffff);
        emitPageState();
      }
    },
    syncViewportMode() {
      if (stage >= 1) {
        turnActive = false;
        turnIsMobile = false;
        turnGroup.visible = false;
        matLeftTop.color.setHex(0xffffff);
        const maxStage = isMobileBookMode() ? totalMobilePageCount : totalTurns + 1;
        stage = Math.max(1, Math.min(maxStage, stage));
        applySpreadTextures(stage);
      }
      emitPageState();
    },
    turnPage(direction: 'next' | 'prev', closeOnBounds = true) {
      return isMobileBookMode()
        ? startMobilePageTurn(direction, closeOnBounds)
        : startDesktopPageTurn(direction, closeOnBounds);
    },
    getPageState,
    getOpenProgress: () => openProgress,
    hitTest,
    hitCertificate,
    handlePointerUp,
    isAnimating() {
      const coverTarget = stage >= 1 ? 1.0 : 0.0;
      return turnActive || Math.abs(openProgress - coverTarget) > 0.0005;
    },
    update(dt: number) {
      const coverTarget = stage >= 1 ? 1.0 : 0.0;
      let needUpdateBlocks = false;

      if (Math.abs(openProgress - coverTarget) > 0.0005) {
        const opening = coverTarget > openProgress;
        const rate = getBookCoverStepRate(opening);
        openProgress +=
          Math.sign(coverTarget - openProgress) *
          Math.min(Math.abs(coverTarget - openProgress), dt * rate);
        needUpdateBlocks = true;
      }

      if (!needUpdateBlocks && !turnActive) return;

      const openAmt = easeInOutCubic(openProgress);
      const hTotal = INNER_H;
      const activeTurns = isMobileBookMode()
        ? Math.max(1, totalMobilePageCount - 1)
        : totalTurns;

      let liveTurned = Math.max(0, Math.min(activeTurns, stage - 1));
      let te = 0.0;
      let turnJustEnded = false;

      if (turnActive) {
        if (turnIsMobile) {
          const speed = turnDir > 0 ? 2.0 : 2.15;
          mobileTurnU += dt * speed;
          if (mobileTurnU >= 1.0) {
            mobileTurnU = 1.0;
            turnActive = false;
            turnIsMobile = false;
            turnGroup.visible = false;
            matLeftTop.color.setHex(0xffffff);
            applySpreadTextures(stage);
            turnJustEnded = true;
          } else {
            const eased = easeMobilePageTurn(mobileTurnU);
            te =
              turnDir > 0
                ? MOBILE_TURN_EDGE_T + (1.0 - MOBILE_TURN_EDGE_T) * eased
                : 1.0 - (1.0 - MOBILE_TURN_EDGE_T) * eased;
            liveTurned = turnPageIdx + (turnDir > 0 ? eased : 1.0 - eased);
            // Soft warm ambient shadow cast onto the underlying page as the sheet sweeps across
            const shadowAmt = Math.sin(mobileTurnU * Math.PI);
            matLeftTop.color.setRGB(
              1.0 - 0.095 * shadowAmt,
              1.0 - 0.115 * shadowAmt,
              1.0 - 0.125 * shadowAmt,
            );
          }
        } else {
          turnProgress += turnDir * dt * 1.6;
          if (turnDir > 0 && turnProgress >= 1.0) {
            turnProgress = 1.0;
            turnActive = false;
            turnGroup.visible = false;
            applySpreadTextures(stage);
            turnJustEnded = true;
          } else if (turnDir < 0 && turnProgress <= 0.0) {
            turnProgress = 0.0;
            turnActive = false;
            turnGroup.visible = false;
            applySpreadTextures(stage);
            turnJustEnded = true;
          } else {
            te = easeInOutCubic(Math.max(0, Math.min(1, turnProgress)));
            liveTurned = turnPageIdx + te;
          }
        }
      }

      const turnedFrac = Math.max(0.0, Math.min(1.0, liveTurned / activeTurns));
      const leftShare = 0.34 + 0.32 * turnedFrac;
      const hRight = openAmt < 0.04 ? hTotal : hTotal * (1.0 - leftShare);
      const hLeft = openAmt < 0.04 ? 0.0004 : hTotal * leftShare;

      if (needUpdateBlocks) {
        updateCoverMesh(openAmt);
      }
      if (needUpdateBlocks || turnActive || turnJustEnded) {
        rightHalf.updateHalf(openAmt, hRight);
        leftHalf.mesh.visible = openAmt >= 0.04;
        if (leftHalf.mesh.visible) {
          leftHalf.updateHalf(openAmt, hLeft);
        }
      }
      if (turnActive) {
        updateTurningSheet(te, openAmt, hRight, hLeft, turnDir, turnIsMobile);
      }
    },
    dispose() {
      bookDisposed = true;
      removeIdleWarmListeners();
      if (idlePrefetchTimerId !== 0) {
        window.clearTimeout(idlePrefetchTimerId);
        idlePrefetchTimerId = 0;
      }
      if (imageRedrawRetryTimerId !== 0) {
        window.clearTimeout(imageRedrawRetryTimerId);
        imageRedrawRetryTimerId = 0;
      }
      if (idlePrefetchCallbackId !== 0) {
        const win = window as Window & { cancelIdleCallback?: (id: number) => void };
        win.cancelIdleCallback?.(idlePrefetchCallbackId);
        idlePrefetchCallbackId = 0;
      }
      if (imageRedrawRafId !== 0) {
        cancelAnimationFrame(imageRedrawRafId);
        imageRedrawRafId = 0;
      }
      if (idleWarmRafId !== 0) {
        cancelAnimationFrame(idleWarmRafId);
        idleWarmRafId = 0;
      }
      deferredImageTasks.length = 0;
      pendingImageRedraws.length = 0;
      disposableGeometries.forEach((g) => g.dispose());
      disposableMaterials.forEach((m) => m.dispose());
      disposableTextures.forEach((t) => t.dispose());
      scene.remove(bookGroup);
    },
  };
}
