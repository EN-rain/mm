import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { MeshNormalEntry } from '../types/scene';
import { linearHex } from './colorUtils';

export interface WallFramesRigController {
  group: THREE.Group;
  waitReady: () => Promise<void>;
  dispose: () => void;
}

interface WallFramesRigOptions {
  roomRoot: THREE.Object3D;
  maxAniso: number;
  normalMatFront: THREE.MeshNormalMaterial;
  meshEntries: MeshNormalEntry[];
  onAssetLoaded?: () => void;
  onTextureReady?: (tex: THREE.Texture) => void;
  shouldPause?: () => boolean;
  loadingManager?: THREE.LoadingManager;
}

type FrameFinish = 'walnut' | 'birch' | 'rosewood' | 'plum' | 'cream';

type ArtworkSource =
  | { kind: 'url'; url: string; aspect: number; bgFallback: string }
  | {
      kind: 'procedural';
      id:
        | 'kintsugi_arch'
        | 'fuji_dawn'
        | 'vinyl_dusk'
        | 'constellation_chart'
        | 'seigaiha_horizon'
        | 'botanical_lantern';
      w: number;
      h: number;
    };

interface FramePlacementSpec {
  id: string;
  wall: 'east' | 'north' | 'west' | 'south';
  /** Coordinate along the wall horizontal axis in roomRoot-local space:
   *  - east (+X wall) & west (-X wall): Z coordinate
   *  - north (-Z wall) & south (+Z wall): X coordinate
   */
  along: number;
  /** Center Y height in roomRoot-local space. */
  centerY: number;
  /** Outer frame width in meters. */
  outerW: number;
  /** Outer frame height in meters. */
  outerH: number;
  /** Frame molding thickness (border width) in meters. */
  border: number;
  /** Passe-partout mat border width in meters. */
  matBorder: number;
  finish: FrameFinish;
  hasInnerBrassFillet?: boolean;
  artwork: ArtworkSource;
}

const FRAME_SPECS: FramePlacementSpec[] = [
  // 1-4: EAST WALL (+X wall, facing -X) — Gallery above Piano, Vinyl Cabinet & Door corridor
  {
    id: 'east_piano_main',
    wall: 'east',
    along: -1.66,
    centerY: 1.66,
    outerW: 0.50,
    outerH: 0.38,
    border: 0.024,
    matBorder: 0.036,
    finish: 'walnut',
    hasInnerBrassFillet: true,
    artwork: {
      kind: 'url',
      url: '/assets/frames/music-atelier.webp',
      aspect: 4 / 3,
      bgFallback: '#e9d3c5',
    },
  },
  {
    id: 'east_piano_companion',
    wall: 'east',
    along: -1.08,
    centerY: 1.66,
    outerW: 0.33,
    outerH: 0.33,
    border: 0.02,
    matBorder: 0.032,
    finish: 'birch',
    artwork: {
      kind: 'url',
      url: '/assets/frames/botanical-moon.webp',
      aspect: 1,
      bgFallback: '#efe7db',
    },
  },
  {
    id: 'east_vinyl_cat',
    wall: 'east',
    along: -0.10,
    centerY: 1.42,
    outerW: 0.38,
    outerH: 0.38,
    border: 0.022,
    matBorder: 0.034,
    finish: 'rosewood',
    hasInnerBrassFillet: true,
    artwork: {
      kind: 'url',
      url: '/assets/frames/cat-vinyl.webp',
      aspect: 1,
      bgFallback: '#efd6c2',
    },
  },
  {
    id: 'east_door_accent',
    wall: 'east',
    along: 0.84,
    centerY: 1.46,
    outerW: 0.29,
    outerH: 0.38,
    border: 0.018,
    matBorder: 0.028,
    finish: 'birch',
    artwork: {
      kind: 'procedural',
      id: 'kintsugi_arch',
      w: 512,
      h: 680,
    },
  },

  // 5-7: NORTH WALL (-Z wall, facing +Z) — Above PC Desk & between Cubby and Piano corner
  {
    id: 'north_desk_left',
    wall: 'north',
    along: -1.62,
    centerY: 1.56,
    outerW: 0.33,
    outerH: 0.43,
    border: 0.019,
    matBorder: 0.03,
    finish: 'plum',
    artwork: {
      kind: 'url',
      url: '/assets/frames/starry-rooftop.webp',
      aspect: 3 / 4,
      bgFallback: '#cbb7d4',
    },
  },
  {
    id: 'north_desk_center',
    wall: 'north',
    along: -0.92,
    centerY: 1.66,
    outerW: 0.50,
    outerH: 0.38,
    border: 0.023,
    matBorder: 0.035,
    finish: 'birch',
    artwork: {
      kind: 'url',
      url: '/assets/frames/coastal-train.webp',
      aspect: 4 / 3,
      bgFallback: '#f1d4cb',
    },
  },
  {
    id: 'north_chest_right',
    wall: 'north',
    along: 1.56,
    centerY: 1.46,
    outerW: 0.34,
    outerH: 0.44,
    border: 0.021,
    matBorder: 0.032,
    finish: 'walnut',
    hasInnerBrassFillet: true,
    artwork: {
      kind: 'url',
      url: '/assets/frames/sakura-shrine.webp',
      aspect: 3 / 4,
      bgFallback: '#f0cad1',
    },
  },

  // 8-10: WEST WALL (-X wall, facing +X) — Left of Window & Duo above Bed Headboard
  {
    id: 'west_window_left',
    wall: 'west',
    along: -1.66,
    centerY: 1.46,
    outerW: 0.33,
    outerH: 0.43,
    border: 0.02,
    matBorder: 0.03,
    finish: 'birch',
    artwork: {
      kind: 'procedural',
      id: 'fuji_dawn',
      w: 512,
      h: 680,
    },
  },
  {
    id: 'west_bed_head_a',
    wall: 'west',
    along: 1.38,
    centerY: 1.48,
    outerW: 0.32,
    outerH: 0.42,
    border: 0.019,
    matBorder: 0.029,
    finish: 'cream',
    hasInnerBrassFillet: true,
    artwork: {
      kind: 'procedural',
      id: 'vinyl_dusk',
      w: 512,
      h: 680,
    },
  },
  {
    id: 'west_bed_head_b',
    wall: 'west',
    along: 1.82,
    centerY: 1.48,
    outerW: 0.32,
    outerH: 0.32,
    border: 0.019,
    matBorder: 0.028,
    finish: 'birch',
    artwork: {
      kind: 'procedural',
      id: 'constellation_chart',
      w: 560,
      h: 560,
    },
  },

  // 11-12: SOUTH WALL (+Z wall, facing -Z) — Balanced duo beside Bed overlooking the room
  {
    id: 'south_bed_left',
    wall: 'south',
    along: -1.42,
    centerY: 1.46,
    outerW: 0.45,
    outerH: 0.34,
    border: 0.022,
    matBorder: 0.032,
    finish: 'walnut',
    hasInnerBrassFillet: true,
    artwork: {
      kind: 'procedural',
      id: 'seigaiha_horizon',
      w: 680,
      h: 512,
    },
  },
  {
    id: 'south_bed_right',
    wall: 'south',
    along: -0.78,
    centerY: 1.46,
    outerW: 0.31,
    outerH: 0.41,
    border: 0.019,
    matBorder: 0.029,
    finish: 'plum',
    artwork: {
      kind: 'procedural',
      id: 'botanical_lantern',
      w: 512,
      h: 680,
    },
  },
];

function createWoodOrPaintedFrameTexture(
  baseHex: string,
  grainHex: string,
  subtleGrain: boolean,
  maxAniso: number,
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = grainHex;
  const lines = subtleGrain ? 24 : 44;
  for (let i = 0; i < lines; i++) {
    const y = (i / lines) * size;
    ctx.globalAlpha = subtleGrain ? 0.045 + (i % 3) * 0.02 : 0.10 + (i % 4) * 0.04;
    ctx.lineWidth = 1.0 + (i % 3) * 0.5;
    ctx.beginPath();
    for (let x = 0; x <= size; x += 16) {
      const wave = Math.sin((x / size) * Math.PI * 2 + i * 0.6) * 2.1;
      if (x === 0) ctx.moveTo(x, y + wave);
      else ctx.lineTo(x, y + wave);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(maxAniso, 8);
  tex.needsUpdate = true;
  return tex;
}

function createGlassSheenTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0.0, 'rgba(255, 250, 246, 0.22)');
  grad.addColorStop(0.28, 'rgba(255, 250, 246, 0.06)');
  grad.addColorStop(0.55, 'rgba(255, 250, 246, 0.0)');
  grad.addColorStop(1.0, 'rgba(255, 244, 248, 0.08)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.rotate(-0.58);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.fillRect(-80, 92, size * 1.6, 18);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.fillRect(-80, 122, size * 1.6, 7);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(maxAniso, 4);
  tex.needsUpdate = true;
  return tex;
}

function createFallbackPrintTexture(bgHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

type ProceduralArtworkId = Extract<ArtworkSource, { kind: 'procedural' }>['id'];

function paintProceduralArtwork(
  ctx: CanvasRenderingContext2D,
  id: ProceduralArtworkId,
  w: number,
  h: number,
): void {

  const paintPaperGrain = (tint = 'rgba(110, 76, 88, 0.03)') => {
    ctx.fillStyle = tint;
    for (let y = 0; y < h; y += 6) {
      ctx.fillRect(0, y, w, 1);
    }
    for (let x = 0; x < w; x += 9) {
      ctx.fillRect(x, 0, 1, h);
    }
  };

  if (id === 'kintsugi_arch') {
    ctx.fillStyle = '#f6ede3';
    ctx.fillRect(0, 0, w, h);

    // Warm rose dome arch
    ctx.fillStyle = '#d99aa6';
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.43, w * 0.28, Math.PI, 0, false);
    ctx.lineTo(w * 0.78, h * 0.84);
    ctx.lineTo(w * 0.22, h * 0.84);
    ctx.closePath();
    ctx.fill();

    // Terracotta nested offset arch
    ctx.fillStyle = '#c46c72';
    ctx.beginPath();
    ctx.arc(w * 0.42, h * 0.58, w * 0.19, Math.PI, 0, false);
    ctx.lineTo(w * 0.61, h * 0.84);
    ctx.lineTo(w * 0.23, h * 0.84);
    ctx.closePath();
    ctx.fill();

    // Deep plum sun circle
    ctx.fillStyle = '#5d394c';
    ctx.beginPath();
    ctx.arc(w * 0.63, h * 0.26, w * 0.10, 0, Math.PI * 2);
    ctx.fill();

    // Gold leaf kintsugi curve across composition
    ctx.strokeStyle = '#d6a85a';
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(w * 0.16, h * 0.34);
    ctx.bezierCurveTo(w * 0.42, h * 0.36, w * 0.54, h * 0.62, w * 0.84, h * 0.54);
    ctx.stroke();

    paintPaperGrain();
  } else if (id === 'fuji_dawn') {
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.72);
    sky.addColorStop(0.0, '#f7d8df');
    sky.addColorStop(0.55, '#fce9dd');
    sky.addColorStop(1.0, '#f4ede4');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Coral morning sun
    ctx.fillStyle = '#e77f78';
    ctx.beginPath();
    ctx.arc(w * 0.66, h * 0.28, w * 0.13, 0, Math.PI * 2);
    ctx.fill();

    // Mount Fuji silhouette
    ctx.fillStyle = '#6c516a';
    ctx.beginPath();
    ctx.moveTo(w * 0.04, h * 0.72);
    ctx.quadraticCurveTo(w * 0.33, h * 0.61, w * 0.42, h * 0.43);
    ctx.lineTo(w * 0.58, h * 0.43);
    ctx.quadraticCurveTo(w * 0.67, h * 0.61, w * 0.96, h * 0.72);
    ctx.closePath();
    ctx.fill();

    // Snow cap
    ctx.fillStyle = '#fcf6f2';
    ctx.beginPath();
    ctx.moveTo(w * 0.42, h * 0.43);
    ctx.lineTo(w * 0.58, h * 0.43);
    ctx.lineTo(w * 0.635, h * 0.515);
    ctx.lineTo(w * 0.55, h * 0.485);
    ctx.lineTo(w * 0.50, h * 0.525);
    ctx.lineTo(w * 0.45, h * 0.485);
    ctx.lineTo(w * 0.365, h * 0.515);
    ctx.closePath();
    ctx.fill();

    // Misty foreground lake & bands
    ctx.fillStyle = '#dfd1db';
    ctx.fillRect(0, h * 0.72, w, h * 0.28);
    ctx.fillStyle = '#b48fa4';
    for (let i = 0; i < 6; i++) {
      const y = h * (0.76 + i * 0.036);
      ctx.fillRect(w * (0.14 + (i % 2) * 0.08), y, w * (0.64 - i * 0.05), 3);
    }

    // Soft sakura petals drifting in sky
    ctx.fillStyle = '#f29cb1';
    const petals: Array<[number, number, number]> = [
      [0.2, 0.22, 0.4],
      [0.31, 0.16, -0.3],
      [0.25, 0.32, 0.9],
      [0.77, 0.19, -0.6],
      [0.83, 0.35, 0.5],
      [0.16, 0.48, -0.2],
    ];
    for (const [px, py, rot] of petals) {
      ctx.save();
      ctx.translate(w * px, h * py);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.ellipse(0, 0, 8, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    paintPaperGrain();
  } else if (id === 'vinyl_dusk') {
    ctx.fillStyle = '#f5ebe4';
    ctx.fillRect(0, 0, w, h);

    // Soft pastel square block behind vinyl
    const block = ctx.createLinearGradient(w * 0.16, h * 0.14, w * 0.84, h * 0.76);
    block.addColorStop(0, '#f3c3cf');
    block.addColorStop(0.55, '#d39ec0');
    block.addColorStop(1, '#7c5d87');
    ctx.fillStyle = block;
    ctx.fillRect(w * 0.14, h * 0.13, w * 0.72, h * 0.58);

    // Vinyl disc rising cleanly out of sleeve
    const cx = w * 0.5;
    const cy = h * 0.42;
    const vr = w * 0.24;
    ctx.fillStyle = '#2d202d';
    ctx.beginPath();
    ctx.arc(cx, cy, vr, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 224, 236, 0.18)';
    ctx.lineWidth = 1.6;
    for (let r = vr * 0.46; r < vr * 0.94; r += 8) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0.25, Math.PI * 1.15);
      ctx.stroke();
    }

    // Center rose label
    ctx.fillStyle = '#ea93a8';
    ctx.beginPath();
    ctx.arc(cx, cy, vr * 0.33, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f5ebe4';
    ctx.beginPath();
    ctx.arc(cx, cy, vr * 0.08, 0, Math.PI * 2);
    ctx.fill();

    // Minimalist horizontal harmonic rules beneath sleeve
    ctx.strokeStyle = '#624758';
    ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      const y = h * (0.77 + i * 0.028);
      ctx.beginPath();
      ctx.moveTo(w * 0.14, y);
      ctx.lineTo(w * 0.86, y);
      ctx.stroke();
    }
    ctx.fillStyle = '#c46f85';
    ctx.beginPath();
    ctx.arc(w * 0.72, h * 0.798, 9, 0, Math.PI * 2);
    ctx.fill();

    paintPaperGrain();
  } else if (id === 'constellation_chart') {
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.45, 20, w * 0.5, h * 0.5, w * 0.7);
    bg.addColorStop(0, '#443252');
    bg.addColorStop(1, '#251a2f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle geometric astrolabe circles
    ctx.strokeStyle = 'rgba(232, 198, 134, 0.32)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.5, w * 0.38, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.5, w * 0.27, 0, Math.PI * 2);
    ctx.stroke();

    // Golden crescent moon
    ctx.fillStyle = '#ecc982';
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.29, w * 0.075, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3b2b49';
    ctx.beginPath();
    ctx.arc(w * 0.535, h * 0.278, w * 0.068, 0, Math.PI * 2);
    ctx.fill();

    // Constellation lines & stars
    const stars: Array<[number, number, number]> = [
      [0.24, 0.42, 4.2],
      [0.36, 0.48, 3.2],
      [0.44, 0.58, 4.8],
      [0.57, 0.55, 3.6],
      [0.72, 0.46, 4.5],
      [0.64, 0.69, 3.3],
      [0.38, 0.72, 4.0],
    ];
    ctx.strokeStyle = 'rgba(244, 214, 152, 0.55)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    stars.forEach(([sx, sy], idx) => {
      if (idx === 0) ctx.moveTo(w * sx, h * sy);
      else ctx.lineTo(w * sx, h * sy);
    });
    ctx.stroke();

    for (const [sx, sy, sr] of stars) {
      ctx.fillStyle = '#fff5db';
      ctx.beginPath();
      ctx.arc(w * sx, h * sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Scattered tiny pinprick stars
    ctx.fillStyle = 'rgba(255, 240, 224, 0.62)';
    for (let i = 0; i < 36; i++) {
      const x = ((i * 97) % 100) * 0.01 * w;
      const y = ((i * 53 + 17) % 100) * 0.01 * h;
      ctx.beginPath();
      ctx.arc(x, y, 1.3 + (i % 2) * 0.7, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (id === 'seigaiha_horizon') {
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.55);
    sky.addColorStop(0, '#f7e5dc');
    sky.addColorStop(1, '#f4c6cf');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Rising coral sun
    ctx.fillStyle = '#df6f6b';
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.48, w * 0.14, 0, Math.PI * 2);
    ctx.fill();

    // Layered seigaiha waves below horizon
    const waveColors = ['#7c5872', '#9b708b', '#ba8fa5', '#d9b5c3'];
    const rows = 4;
    for (let r = 0; r < rows; r++) {
      const y = h * (0.50 + r * 0.125);
      const radius = 56;
      const stepX = radius * 1.65;
      const offsetX = (r % 2) * (stepX * 0.5);
      ctx.fillStyle = waveColors[r];
      ctx.fillRect(0, y, w, h - y);

      for (let x = -stepX + offsetX; x <= w + stepX; x += stepX) {
        ctx.fillStyle = waveColors[r];
        ctx.beginPath();
        ctx.arc(x, y, radius, Math.PI, 0, false);
        ctx.fill();

        ctx.strokeStyle = '#f8ece6';
        ctx.lineWidth = 2.4;
        for (const ring of [0.85, 0.62, 0.38]) {
          ctx.beginPath();
          ctx.arc(x, y, radius * ring, Math.PI, 0, false);
          ctx.stroke();
        }
      }
    }

    paintPaperGrain();
  } else {
    // botanical_lantern
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#f6ebe3');
    bg.addColorStop(1, '#eed8dc');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Hanging cord
    ctx.strokeStyle = '#4f3544';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(w * 0.52, 0);
    ctx.lineTo(w * 0.52, h * 0.30);
    ctx.stroke();

    // Warm glowing paper chochin lantern
    const lx = w * 0.52;
    const ly = h * 0.48;
    const lw = w * 0.19;
    const lh = h * 0.24;
    const glow = ctx.createRadialGradient(lx, ly, 12, lx, ly, lw * 1.8);
    glow.addColorStop(0, 'rgba(255, 212, 168, 0.65)');
    glow.addColorStop(1, 'rgba(255, 212, 168, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(lx, ly, lw * 1.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f9d3b8';
    ctx.beginPath();
    ctx.ellipse(lx, ly, lw, lh, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(130, 74, 88, 0.38)';
    ctx.lineWidth = 2;
    for (const frac of [-0.52, -0.2, 0.15, 0.5]) {
      ctx.beginPath();
      ctx.moveTo(lx - lw * 0.92, ly + lh * frac);
      ctx.quadraticCurveTo(lx, ly + lh * (frac + 0.08), lx + lw * 0.92, ly + lh * frac);
      ctx.stroke();
    }

    // Top/bottom caps
    ctx.fillStyle = '#472f3d';
    ctx.fillRect(lx - lw * 0.42, ly - lh - 6, lw * 0.84, 14);
    ctx.fillRect(lx - lw * 0.38, ly + lh - 6, lw * 0.76, 13);

    // Plum branch curving across top-left corner
    ctx.strokeStyle = '#4a3140';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, h * 0.16);
    ctx.quadraticCurveTo(w * 0.24, h * 0.24, w * 0.39, h * 0.18);
    ctx.stroke();

    const blossoms: Array<[number, number, number]> = [
      [0.14, 0.18, 12],
      [0.24, 0.22, 10],
      [0.34, 0.19, 13],
      [0.41, 0.17, 9],
    ];
    for (const [bx, by, br] of blossoms) {
      ctx.fillStyle = '#e78fa3';
      for (let p = 0; p < 5; p++) {
        const a = (p / 5) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(w * bx + Math.cos(a) * br * 0.6, h * by + Math.sin(a) * br * 0.6, br * 0.55, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#f8e3a8';
      ctx.beginPath();
      ctx.arc(w * bx, h * by, br * 0.24, 0, Math.PI * 2);
      ctx.fill();
    }

    paintPaperGrain();
  }
}

/**
 * Probes the inner surface coordinate of `mesh_275` along each room wall so every
 * frame mounts flush without z-fighting or floating gaps.
 */
function measureInnerWallPlanes(roomRoot: THREE.Object3D): {
  eastX: number;
  westX: number;
  northZ: number;
  southZ: number;
} {
  const defaults = {
    eastX: 2.6425,
    westX: -2.38,
    northZ: -2.402,
    southZ: 2.398,
  };

  const wallMesh = roomRoot.getObjectByName('mesh_275') as THREE.Mesh | undefined;
  if (!wallMesh) return defaults;

  roomRoot.updateMatrixWorld(true);
  const raycaster = new THREE.Raycaster();
  const invRoot = new THREE.Matrix4().copy(roomRoot.matrixWorld).invert();
  const probe = (
    localOrigin: THREE.Vector3,
    localDir: THREE.Vector3,
    axis: 'x' | 'z',
    fallback: number,
  ): number => {
    const worldOrigin = localOrigin.clone().applyMatrix4(roomRoot.matrixWorld);
    const worldDir = localDir
      .clone()
      .transformDirection(roomRoot.matrixWorld)
      .normalize();
    raycaster.set(worldOrigin, worldDir);
    const hits = raycaster.intersectObject(wallMesh, false);
    if (hits.length === 0) return fallback;
    const localHit = hits[0].point.clone().applyMatrix4(invRoot);
    const value = axis === 'x' ? localHit.x : localHit.z;
    if (!Number.isFinite(value) || Math.abs(value - fallback) > 0.14) {
      return fallback;
    }
    return value;
  };

  return {
    eastX: probe(new THREE.Vector3(0, 1.45, -1.55), new THREE.Vector3(1, 0, 0), 'x', defaults.eastX),
    westX: probe(new THREE.Vector3(0, 1.45, -1.60), new THREE.Vector3(-1, 0, 0), 'x', defaults.westX),
    northZ: probe(new THREE.Vector3(-0.85, 1.55, 0), new THREE.Vector3(0, 0, -1), 'z', defaults.northZ),
    southZ: probe(new THREE.Vector3(-1.35, 1.45, 0), new THREE.Vector3(0, 0, 1), 'z', defaults.southZ),
  };
}

/**
 * Adds a curated collection of beveled 3D picture frames across all four bedroom walls,
 * blending pastel-warm anime/illustration WebP prints and Japanese minimalist art studies
 * tuned to the cel-shaded lighting and edge-outline pass.
 */
export function createWallFramesRig(opts: WallFramesRigOptions): WallFramesRigController {
  const {
    roomRoot,
    maxAniso,
    normalMatFront,
    meshEntries,
    onAssetLoaded,
    onTextureReady,
    shouldPause,
    loadingManager,
  } = opts;

  const group = new THREE.Group();
  group.name = 'WallPictureFramesGroup';
  roomRoot.add(group);

  let disposed = false;
  let pendingTaskTimerId = 0;
  const pendingFrameTasks: Array<() => void> = [];
  const artworkReadyPromises: Promise<void>[] = [];
  const disposables: Array<{ dispose: () => void }> = [];
  const addedEntries: MeshNormalEntry[] = [];

  const pumpPendingFrameTasks = () => {
    pendingTaskTimerId = 0;
    if (disposed || pendingFrameTasks.length === 0) return;
    if (shouldPause?.()) {
      pendingTaskTimerId = window.setTimeout(pumpPendingFrameTasks, 60);
      return;
    }
    const next = pendingFrameTasks.shift();
    next?.();
    if (!disposed && pendingFrameTasks.length > 0) {
      pendingTaskTimerId = window.setTimeout(pumpPendingFrameTasks, 0);
    } else if (!disposed) {
      onAssetLoaded?.();
    }
  };

  const enqueueFrameTask = (task: () => void) => {
    if (disposed) return;
    pendingFrameTasks.push(task);
    if (pendingTaskTimerId === 0) {
      pendingTaskTimerId = window.setTimeout(pumpPendingFrameTasks, 0);
    }
  };

  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const registerSolidMesh = (mesh: THREE.Mesh, options?: { castShadow?: boolean }) => {
    mesh.castShadow = options?.castShadow ?? false;
    mesh.receiveShadow = true;

    const entry: MeshNormalEntry = {
      mesh,
      isArray: false,
      litMats: [mesh.material as THREE.Material],
      normalMats: [normalMatFront],
    };
    meshEntries.push(entry);
    addedEntries.push(entry);
  };

  // Shared wood & painted frame materials
  const walnutTex = track(createWoodOrPaintedFrameTexture('#7a503b', '#4d2f21', false, maxAniso));
  const birchTex = track(createWoodOrPaintedFrameTexture('#e9cbb0', '#c79b73', false, maxAniso));
  const rosewoodTex = track(createWoodOrPaintedFrameTexture('#91534c', '#5e2e2a', false, maxAniso));
  const plumTex = track(createWoodOrPaintedFrameTexture('#5b3d53', '#3d2738', true, maxAniso));
  const creamTex = track(createWoodOrPaintedFrameTexture('#f4ebe1', '#d9cbbf', true, maxAniso));
  const glassSheenTex = track(createGlassSheenTexture(maxAniso));

  const frameMaterials: Record<FrameFinish, THREE.MeshLambertMaterial> = {
    walnut: track(
      new THREE.MeshLambertMaterial({
        name: 'wall_frame_walnut',
        map: walnutTex,
        color: linearHex(0xffffff),
        emissive: linearHex(0x3a2319),
        emissiveIntensity: 0.16,
      }),
    ),
    birch: track(
      new THREE.MeshLambertMaterial({
        name: 'wall_frame_birch',
        map: birchTex,
        color: linearHex(0xffffff),
        emissive: linearHex(0x4a3425),
        emissiveIntensity: 0.18,
      }),
    ),
    rosewood: track(
      new THREE.MeshLambertMaterial({
        name: 'wall_frame_rosewood',
        map: rosewoodTex,
        color: linearHex(0xffffff),
        emissive: linearHex(0x3e2022),
        emissiveIntensity: 0.17,
      }),
    ),
    plum: track(
      new THREE.MeshLambertMaterial({
        name: 'wall_frame_plum',
        map: plumTex,
        color: linearHex(0xffffff),
        emissive: linearHex(0x2f1f2b),
        emissiveIntensity: 0.18,
      }),
    ),
    cream: track(
      new THREE.MeshLambertMaterial({
        name: 'wall_frame_cream',
        map: creamTex,
        color: linearHex(0xffffff),
        emissive: linearHex(0x4b4038),
        emissiveIntensity: 0.16,
      }),
    ),
  };

  const matBoardMaterial = track(
    new THREE.MeshLambertMaterial({
      name: 'wall_frame_passepartout',
      color: linearHex(0xf9f3ea),
      emissive: linearHex(0x5a4f46),
      emissiveIntensity: 0.22,
    }),
  );

  const brassFilletMaterial = track(
    new THREE.MeshLambertMaterial({
      name: 'wall_frame_brass_fillet',
      color: linearHex(0xdcb472),
      emissive: linearHex(0x5c4722),
      emissiveIntensity: 0.2,
    }),
  );

  const glassMaterial = track(
    new THREE.MeshBasicMaterial({
      name: 'wall_frame_glass_sheen',
      map: glassSheenTex,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );

  const walls = measureInnerWallPlanes(roomRoot);
  const texLoader = new THREE.TextureLoader(loadingManager);

  interface FrameMergeBucket {
    name: string;
    material: THREE.Material;
    solid: boolean;
    geos: THREE.BufferGeometry[];
  }
  const mergeBuckets = new Map<THREE.Material, FrameMergeBucket>();
  const tmpPartMat = new THREE.Matrix4();
  const tmpFrameMat = new THREE.Matrix4();
  const tmpFrameQuat = new THREE.Quaternion();
  const tmpFramePos = new THREE.Vector3();
  const unitScale = new THREE.Vector3(1, 1, 1);
  const yAxis = new THREE.Vector3(0, 1, 0);

  const pushBakedPart = (
    name: string,
    material: THREE.Material,
    solid: boolean,
    geo: THREE.BufferGeometry,
    lx: number,
    ly: number,
    lz: number,
  ) => {
    tmpPartMat.makeTranslation(lx, ly, lz);
    tmpPartMat.premultiply(tmpFrameMat);
    geo.applyMatrix4(tmpPartMat);
    let bucket = mergeBuckets.get(material);
    if (!bucket) {
      bucket = { name, material, solid, geos: [] };
      mergeBuckets.set(material, bucket);
    }
    bucket.geos.push(geo);
  };

  // Shared procedural artwork atlas (3 cols x 2 rows, full native pixel resolution per print with 6px padding).
  // Merges all 6 procedural wall art planes into 1 mesh, 1 material, and 1 CanvasTexture (saving 10 draw calls/frame).
  const ATLAS_COLS = 3;
  const ATLAS_CELL_W = 680;
  const ATLAS_CELL_H = 680;
  const ATLAS_PAD = 6;
  const ATLAS_W = ATLAS_COLS * (ATLAS_CELL_W + ATLAS_PAD * 2);
  const ATLAS_H = 2 * (ATLAS_CELL_H + ATLAS_PAD * 2);
  const proceduralAtlasCanvas = document.createElement('canvas');
  proceduralAtlasCanvas.width = ATLAS_W;
  proceduralAtlasCanvas.height = ATLAS_H;
  const proceduralAtlasCtx = proceduralAtlasCanvas.getContext('2d')!;
  proceduralAtlasCtx.fillStyle = '#f4ebe2';
  proceduralAtlasCtx.fillRect(0, 0, ATLAS_W, ATLAS_H);

  const proceduralAtlasTex = track(new THREE.CanvasTexture(proceduralAtlasCanvas));
  proceduralAtlasTex.colorSpace = THREE.SRGBColorSpace;
  proceduralAtlasTex.anisotropy = Math.min(maxAniso, 8);
  proceduralAtlasTex.needsUpdate = true;

  const proceduralAtlasMat = track(
    new THREE.MeshLambertMaterial({
      name: 'wall_art_procedural_atlas',
      map: proceduralAtlasTex,
      color: linearHex(0xffffff),
      emissive: linearHex(0xffffff),
      emissiveMap: proceduralAtlasTex,
      emissiveIntensity: 0.24,
    }),
  );

  let nextProceduralSlot = 0;
  const proceduralArtGeos: THREE.BufferGeometry[] = [];
  let remainingProceduralPaints = 0;
  for (let i = 0; i < FRAME_SPECS.length; i++) {
    if (FRAME_SPECS[i].artwork.kind === 'procedural') remainingProceduralPaints += 1;
  }

  const buildFrameAssembly = (spec: FramePlacementSpec) => {
    // Position flush on the corresponding room wall with +Z of frame facing into the room
    const wallMountOffset = 0.0015;
    let rotY = 0;
    if (spec.wall === 'east') {
      tmpFramePos.set(walls.eastX - wallMountOffset, spec.centerY, spec.along);
      rotY = -Math.PI / 2;
    } else if (spec.wall === 'west') {
      tmpFramePos.set(walls.westX + wallMountOffset, spec.centerY, spec.along);
      rotY = Math.PI / 2;
    } else if (spec.wall === 'north') {
      tmpFramePos.set(spec.along, spec.centerY, walls.northZ + wallMountOffset);
      rotY = 0;
    } else {
      tmpFramePos.set(spec.along, spec.centerY, walls.southZ - wallMountOffset);
      rotY = Math.PI;
    }
    tmpFrameQuat.setFromAxisAngle(yAxis, rotY);
    tmpFrameMat.compose(tmpFramePos, tmpFrameQuat, unitScale);

    const { outerW, outerH, border, matBorder } = spec;
    const frameDepth = 0.022;
    const innerOpeningW = Math.max(0.08, outerW - border * 2);
    const innerOpeningH = Math.max(0.08, outerH - border * 2);
    const artW = Math.max(0.05, innerOpeningW - matBorder * 2);
    const artH = Math.max(0.05, innerOpeningH - matBorder * 2);
    const mat = frameMaterials[spec.finish];

    // 1. Mitered-look 4-bar frame perimeter (z=0..frameDepth, sealed against wall behind opaque mat)
    const finishBucketName = `wall_frames_${spec.finish}_merged`;
    pushBakedPart(
      finishBucketName,
      mat,
      true,
      new THREE.BoxGeometry(outerW, border, frameDepth),
      0,
      outerH * 0.5 - border * 0.5,
      frameDepth * 0.5,
    );
    pushBakedPart(
      finishBucketName,
      mat,
      true,
      new THREE.BoxGeometry(outerW, border, frameDepth),
      0,
      -outerH * 0.5 + border * 0.5,
      frameDepth * 0.5,
    );
    pushBakedPart(
      finishBucketName,
      mat,
      true,
      new THREE.BoxGeometry(border, innerOpeningH, frameDepth),
      -outerW * 0.5 + border * 0.5,
      0,
      frameDepth * 0.5,
    );
    pushBakedPart(
      finishBucketName,
      mat,
      true,
      new THREE.BoxGeometry(border, innerOpeningH, frameDepth),
      outerW * 0.5 - border * 0.5,
      0,
      frameDepth * 0.5,
    );

    // Optional warm brass inner fillet liner for museum-grade depth
    if (spec.hasInnerBrassFillet) {
      const filletT = 0.0045;
      const filletD = 0.015;
      const filletH = Math.max(0.02, innerOpeningH - filletT * 2);
      pushBakedPart(
        'wall_frames_brass_merged',
        brassFilletMaterial,
        true,
        new THREE.BoxGeometry(innerOpeningW, filletT, filletD),
        0,
        innerOpeningH * 0.5 - filletT * 0.5,
        filletD * 0.5,
      );
      pushBakedPart(
        'wall_frames_brass_merged',
        brassFilletMaterial,
        true,
        new THREE.BoxGeometry(innerOpeningW, filletT, filletD),
        0,
        -innerOpeningH * 0.5 + filletT * 0.5,
        filletD * 0.5,
      );
      pushBakedPart(
        'wall_frames_brass_merged',
        brassFilletMaterial,
        true,
        new THREE.BoxGeometry(filletT, filletH, filletD),
        -innerOpeningW * 0.5 + filletT * 0.5,
        0,
        filletD * 0.5,
      );
      pushBakedPart(
        'wall_frames_brass_merged',
        brassFilletMaterial,
        true,
        new THREE.BoxGeometry(filletT, filletH, filletD),
        innerOpeningW * 0.5 - filletT * 0.5,
        0,
        filletD * 0.5,
      );
    }

    // 3. Recessed archival cream passe-partout mat board
    pushBakedPart(
      'wall_frames_matboard_merged',
      matBoardMaterial,
      true,
      new THREE.PlaneGeometry(innerOpeningW, innerOpeningH),
      0,
      0,
      0.0095,
    );

    // 4. Artwork print plane
    if (spec.artwork.kind === 'procedural') {
      const procArtwork = spec.artwork;
      const slot = nextProceduralSlot++;
      const col = slot % ATLAS_COLS;
      const row = Math.floor(slot / ATLAS_COLS);
      const cellOx = col * (ATLAS_CELL_W + ATLAS_PAD * 2) + ATLAS_PAD;
      const cellOy = row * (ATLAS_CELL_H + ATLAS_PAD * 2) + ATLAS_PAD;

      const uMin = cellOx / ATLAS_W;
      const uMax = (cellOx + procArtwork.w) / ATLAS_W;
      const vTop = 1 - cellOy / ATLAS_H;
      const vBot = 1 - (cellOy + procArtwork.h) / ATLAS_H;

      const planeGeo = new THREE.PlaneGeometry(artW, artH);
      const uvAttr = planeGeo.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uvAttr.count; i++) {
        const u = uvAttr.getX(i);
        const v = uvAttr.getY(i);
        uvAttr.setXY(i, uMin + u * (uMax - uMin), vBot + v * (vTop - vBot));
      }
      uvAttr.needsUpdate = true;

      tmpPartMat.makeTranslation(0, 0, 0.0118);
      tmpPartMat.premultiply(tmpFrameMat);
      planeGeo.applyMatrix4(tmpPartMat);
      proceduralArtGeos.push(planeGeo);

      artworkReadyPromises.push(
        new Promise<void>((resolve) => {
          enqueueFrameTask(() => {
            try {
              if (!disposed) {
                proceduralAtlasCtx.save();
                proceduralAtlasCtx.beginPath();
                proceduralAtlasCtx.rect(cellOx, cellOy, procArtwork.w, procArtwork.h);
                proceduralAtlasCtx.clip();
                proceduralAtlasCtx.translate(cellOx, cellOy);
                paintProceduralArtwork(
                  proceduralAtlasCtx,
                  procArtwork.id,
                  procArtwork.w,
                  procArtwork.h,
                );
                proceduralAtlasCtx.restore();

                remainingProceduralPaints -= 1;
                if (remainingProceduralPaints <= 0) {
                  proceduralAtlasTex.needsUpdate = true;
                  onTextureReady?.(proceduralAtlasTex);
                }
              }
            } finally {
              resolve();
            }
          });
        }),
      );
    } else {
      const targetUrl = spec.artwork.url;
      const cachedImg = THREE.Cache.get(targetUrl) as HTMLImageElement | undefined;
      const hasCachedImg = !!(
        cachedImg &&
        typeof cachedImg.naturalWidth === 'number' &&
        cachedImg.naturalWidth > 0
      );

      let initialTex: THREE.Texture;
      let fallbackTex: THREE.CanvasTexture | null = null;
      if (hasCachedImg) {
        const tex = new THREE.Texture(cachedImg);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = Math.min(maxAniso, 8);
        tex.needsUpdate = true;
        initialTex = track(tex);
        onTextureReady?.(initialTex);
      } else {
        fallbackTex = track(createFallbackPrintTexture(spec.artwork.bgFallback));
        initialTex = fallbackTex;
      }

      const artMat = track(
        new THREE.MeshLambertMaterial({
          name: `wall_art_${spec.id}`,
          map: initialTex,
          color: linearHex(0xffffff),
          emissive: linearHex(0xffffff),
          emissiveMap: initialTex,
          emissiveIntensity: 0.24,
        }),
      );

      const artGeo = track(new THREE.PlaneGeometry(artW, artH));
      artGeo.translate(0, 0, 0.0118);
      const artMesh = new THREE.Mesh(artGeo, artMat);
      artMesh.name = `wall_art_${spec.id}`;
      artMesh.position.copy(tmpFramePos);
      artMesh.rotation.y = rotY;
      group.add(artMesh);
      registerSolidMesh(artMesh);

      if (fallbackTex) {
        const toDisposeFallback = fallbackTex;
        artworkReadyPromises.push(
          new Promise<void>((resolve) => {
            texLoader.load(
              targetUrl,
              (loadedTex) => {
                if (disposed) {
                  loadedTex.dispose();
                  resolve();
                  return;
                }
                loadedTex.colorSpace = THREE.SRGBColorSpace;
                loadedTex.anisotropy = Math.min(maxAniso, 8);
                loadedTex.needsUpdate = true;
                track(loadedTex);

                onTextureReady?.(loadedTex);
                artMat.map = loadedTex;
                artMat.emissiveMap = loadedTex;
                artMat.needsUpdate = true;
                toDisposeFallback.dispose();
                onAssetLoaded?.();
                resolve();
              },
              undefined,
              (err) => {
                console.error(`Failed to load wall print ${targetUrl}:`, err);
                resolve();
              },
            );
          }),
        );
      }
    }

    // 5. Subtle glazed acrylic sheen over the inner opening (excluded from outline pass)
    pushBakedPart(
      'wall_frames_glass_merged',
      glassMaterial,
      false,
      new THREE.PlaneGeometry(innerOpeningW, innerOpeningH),
      0,
      0,
      0.0146,
    );
  };

  for (let i = 0; i < FRAME_SPECS.length; i++) {
    buildFrameAssembly(FRAME_SPECS[i]);
  }

  // Merge all 6 procedural artwork planes into a single atlas-textured draw call
  if (proceduralArtGeos.length > 0) {
    const mergedProcArtGeo = mergeGeometries(proceduralArtGeos, false);
    for (let i = 0; i < proceduralArtGeos.length; i++) {
      proceduralArtGeos[i].dispose();
    }
    if (mergedProcArtGeo) {
      track(mergedProcArtGeo);
      const mergedProcArtMesh = new THREE.Mesh(mergedProcArtGeo, proceduralAtlasMat);
      mergedProcArtMesh.name = 'wall_art_procedural_merged';
      group.add(mergedProcArtMesh);
      registerSolidMesh(mergedProcArtMesh);
    }
  }

  // Merge all static frame components by shared material to eliminate ~107 redundant draw calls
  for (const bucket of mergeBuckets.values()) {
    const mergedGeo = mergeGeometries(bucket.geos, false);
    for (let i = 0; i < bucket.geos.length; i++) {
      bucket.geos[i].dispose();
    }
    if (!mergedGeo) continue;
    track(mergedGeo);
    const mergedMesh = new THREE.Mesh(mergedGeo, bucket.material);
    mergedMesh.name = bucket.name;
    if (bucket.solid) {
      registerSolidMesh(mergedMesh);
    } else {
      mergedMesh.castShadow = false;
      mergedMesh.receiveShadow = false;
    }
    group.add(mergedMesh);
  }

  group.updateMatrixWorld(true);
  group.matrixAutoUpdate = false;
  group.traverse((obj) => {
    obj.matrixAutoUpdate = false;
  });

  onAssetLoaded?.();

  const readyPromise = Promise.allSettled(artworkReadyPromises).then(() => {
    if (!disposed) {
      onAssetLoaded?.();
    }
  });

  return {
    group,
    waitReady() {
      return Promise.race([
        readyPromise,
        new Promise<void>((resolve) => window.setTimeout(resolve, 4500)),
      ]);
    },
    dispose() {
      disposed = true;
      if (pendingTaskTimerId !== 0) {
        window.clearTimeout(pendingTaskTimerId);
        pendingTaskTimerId = 0;
      }
      pendingFrameTasks.length = 0;
      for (let i = 0; i < addedEntries.length; i++) {
        const idx = meshEntries.indexOf(addedEntries[i]);
        if (idx >= 0) meshEntries.splice(idx, 1);
      }
      roomRoot.remove(group);
      for (let i = 0; i < disposables.length; i++) {
        disposables[i].dispose();
      }
    },
  };
}
