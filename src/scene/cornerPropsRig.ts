import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { MeshNormalEntry } from '../types/scene';
import { linearHex } from './colorUtils';
import { createGltfLoader } from './gltfLoaderFactory';

export interface CornerPropsRigController {
  group: THREE.Group;
  loadSlippers: (loadingManager?: THREE.LoadingManager) => void;
  dispose: () => void;
}

interface CornerPropsRigOptions {
  roomRoot: THREE.Object3D;
  /** Exact top surface Y of the wooden floorboards in roomRoot-local space. */
  floorY: number;
  maxAniso: number;
  normalMatFront: THREE.MeshNormalMaterial;
  normalMatDouble: THREE.MeshNormalMaterial;
  meshEntries: MeshNormalEntry[];
  onAssetLoaded?: () => void;
  onPrepareProp?: (root: THREE.Object3D) => Promise<void>;
  loadingManager?: THREE.LoadingManager;
  deferSlippers?: boolean;
}

const BUNNY_SLIPPERS_GLB_URL = '/assets/models/bunny_slippers.glb';
const HOUSE_SLIPPERS_GLB_URL = '/assets/models/house_slippers.glb';

const woodGrainCanvasCache = new Map<string, HTMLCanvasElement>();

export function createWoodGrainTexture(
  baseHex: string,
  grainHex: string,
  maxAniso: number,
): THREE.CanvasTexture {
  const cacheKey = `${baseHex}|${grainHex}`;
  let canvas = woodGrainCanvasCache.get(cacheKey);
  if (!canvas) {
    const size = 256;
    canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = grainHex;
    for (let i = 0; i < 42; i++) {
      const y = (i / 42) * size + (i % 3) * 1.4;
      ctx.globalAlpha = 0.08 + (i % 4) * 0.035;
      ctx.lineWidth = 1.2 + (i % 3) * 0.6;
      ctx.beginPath();
      for (let x = 0; x <= size; x += 16) {
        const wave = Math.sin((x / size) * Math.PI * 2 + i * 0.7) * 2.5;
        if (x === 0) ctx.moveTo(x, y + wave);
        else ctx.lineTo(x, y + wave);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    woodGrainCanvasCache.set(cacheKey, canvas);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(maxAniso, 8);
  tex.needsUpdate = true;
  return tex;
}

function createWovenFabricTexture(
  baseHex: string,
  stripeHex: string,
  maxAniso: number,
): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = stripeHex;
  ctx.globalAlpha = 0.14;
  for (let i = 0; i < size; i += 4) {
    ctx.fillRect(i, 0, 1, size);
    ctx.fillRect(0, i, size, 1);
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  tex.anisotropy = Math.min(maxAniso, 4);
  tex.needsUpdate = true;
  return tex;
}

function createRoundedBoxShape(w: number, d: number, r: number): THREE.Shape {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const rr = Math.min(r, hw * 0.45, hd * 0.45);
  const s = new THREE.Shape();
  s.moveTo(-hw + rr, -hd);
  s.lineTo(hw - rr, -hd);
  s.absarc(hw - rr, -hd + rr, rr, -Math.PI / 2, 0, false);
  s.lineTo(hw, hd - rr);
  s.absarc(hw - rr, hd - rr, rr, 0, Math.PI / 2, false);
  s.lineTo(-hw + rr, hd);
  s.absarc(-hw + rr, hd - rr, rr, Math.PI / 2, Math.PI, false);
  s.lineTo(-hw, -hd + rr);
  s.absarc(-hw + rr, -hd + rr, rr, Math.PI, Math.PI * 1.5, false);
  return s;
}

function createChessboardTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#6f4835';
  ctx.fillRect(0, 0, size, size);

  const pad = 16;
  const boardPx = size - pad * 2;
  const sq = boardPx / 8;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const isLight = (r + c) % 2 === 0;
      ctx.fillStyle = isLight ? '#f4e8d4' : '#5c3a2c';
      const x = pad + c * sq;
      const y = pad + r * sq;
      ctx.fillRect(x, y, sq + 0.5, sq + 0.5);

      // Subtle wood grain streak per square
      ctx.fillStyle = isLight ? 'rgba(182, 140, 102, 0.14)' : 'rgba(28, 14, 10, 0.16)';
      for (let g = 0; g < 3; g++) {
        ctx.fillRect(x + 2, y + 8 + g * 18, sq - 4, 1.5);
      }
    }
  }

  ctx.strokeStyle = '#3a2219';
  ctx.lineWidth = 3;
  ctx.strokeRect(pad, pad, boardPx, boardPx);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(maxAniso, 8);
  tex.needsUpdate = true;
  return tex;
}

function createPlayingCardAtlasTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 512;
  const half = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#fbf6ee';
  ctx.fillRect(0, 0, size, size);

  const drawFaceCard = (
    ox: number,
    oy: number,
    rank: string,
    suit: string,
    color: string,
  ) => {
    ctx.fillStyle = '#fbf6ee';
    ctx.fillRect(ox, oy, half, half);

    // Inner thin card frame
    ctx.strokeStyle = 'rgba(72, 52, 46, 0.25)';
    ctx.lineWidth = 2;
    ctx.strokeRect(ox + 12, oy + 12, half - 24, half - 24);

    // Top-left corner pip
    ctx.fillStyle = color;
    ctx.font = 'bold 34px Georgia, serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(rank, ox + 22, oy + 18);
    ctx.font = '28px Georgia, serif';
    ctx.fillText(suit, ox + 23, oy + 54);

    // Bottom-right inverted corner pip
    ctx.save();
    ctx.translate(ox + half - 22, oy + half - 18);
    ctx.rotate(Math.PI);
    ctx.font = 'bold 34px Georgia, serif';
    ctx.fillText(rank, 0, 0);
    ctx.font = '28px Georgia, serif';
    ctx.fillText(suit, 1, 36);
    ctx.restore();

    // Center bold emblem
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 92px Georgia, serif';
    ctx.fillText(suit, ox + half * 0.5, oy + half * 0.5 + 4);
  };

  // Quadrant 0: Ace of Spades (top-left)
  drawFaceCard(0, 0, 'A', '♠', '#2a2229');
  // Quadrant 1: Queen of Hearts (top-right)
  drawFaceCard(half, 0, 'Q', '♥', '#b83246');
  // Quadrant 2: King of Diamonds (bottom-left)
  drawFaceCard(0, half, 'K', '♦', '#c43b3b');

  // Quadrant 3: Ornate Crimson Card Back (bottom-right)
  const bx = half;
  const by = half;
  ctx.fillStyle = '#fbf6ee';
  ctx.fillRect(bx, by, half, half);
  ctx.fillStyle = '#7e2a41';
  ctx.fillRect(bx + 12, by + 12, half - 24, half - 24);
  ctx.strokeStyle = '#f2dec2';
  ctx.lineWidth = 3;
  ctx.strokeRect(bx + 20, by + 20, half - 40, half - 40);

  ctx.strokeStyle = 'rgba(242, 222, 194, 0.32)';
  ctx.lineWidth = 1.5;
  for (let d = -half; d < half; d += 22) {
    ctx.beginPath();
    ctx.moveTo(bx + 24, by + 24 + d);
    ctx.lineTo(bx + half - 24, by + half - 24 + d);
    ctx.stroke();
  }
  ctx.fillStyle = '#7e2a41';
  ctx.fillRect(bx + half * 0.5 - 32, by + half * 0.5 - 32, 64, 64);
  ctx.strokeStyle = '#f2dec2';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(bx + half * 0.5 - 32, by + half * 0.5 - 32, 64, 64);
  ctx.fillStyle = '#e7c587';
  ctx.beginPath();
  ctx.arc(bx + half * 0.5, by + half * 0.5, 13, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(maxAniso, 8);
  tex.needsUpdate = true;
  return tex;
}

function createTowerFanGrilleTexture(maxAniso: number): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#23252d';
  ctx.fillRect(0, 0, w, h);

  // Crisp vertical louver fins inside air exhaust bay
  const slats = 11;
  const padX = 14;
  const innerW = w - padX * 2;
  const stepX = innerW / slats;
  for (let i = 0; i < slats; i++) {
    const sx = padX + i * stepX;
    ctx.fillStyle = '#3b3f4c';
    ctx.fillRect(sx + 3, 18, Math.max(4, stepX - 8), h - 36);
    ctx.fillStyle = '#575d6e';
    ctx.fillRect(sx + 3, 18, 2.5, h - 36);
  }

  // Subtle horizontal structural ribs
  ctx.fillStyle = '#1b1d24';
  for (const ry of [128, 256, 384]) {
    ctx.fillRect(padX, ry - 4, innerW, 8);
  }

  // Soft mint LED display indicator near top of front louver column
  ctx.fillStyle = '#161820';
  ctx.fillRect(w * 0.5 - 28, 26, 56, 22);
  ctx.fillStyle = '#6ce0d2';
  ctx.fillRect(w * 0.5 - 14, 34, 28, 5);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(maxAniso, 8);
  tex.needsUpdate = true;
  return tex;
}

function createTowerFanTopCapTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#2a2d36';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#484d5c';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(128, 128, 114, 0, Math.PI * 2);
  ctx.stroke();

  // Power button ring + glowing teal indicator dots
  ctx.strokeStyle = '#6ce0d2';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(128, 148, 24, -Math.PI * 0.35, Math.PI * 1.35);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(128, 120);
  ctx.lineTo(128, 144);
  ctx.stroke();

  ctx.fillStyle = '#6ce0d2';
  for (const dx of [-32, 0, 32]) {
    ctx.beginPath();
    ctx.arc(128 + dx, 84, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(maxAniso, 8);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Adds bespoke corner furnishings in the open zones:
 * 1. Space below the air conditioner (+X wall, between piano and bedroom door):
 *    - Low Birch Vinyl/Record Cabinet filled with colorful LP sleeves, book stack, mini succulent,
 *      plus a mid-game wooden chessboard and messy scattered playing cards on top.
 * 2. Area beneath the wall mirror (+Z wall, between trash can and door corner):
 *    - Entryway Bench with plush tufted cushion and slatted lower rack stocked with
 *      free CC-BY open-source 3D slippers (Bunny Slippers + House Slippers).
 * 3. (-X, -Z) room corner beside the computer desk:
 *    - Sleek modern cream-and-charcoal tower fan.
 */
export function createCornerPropsRig(opts: CornerPropsRigOptions): CornerPropsRigController {
  const {
    roomRoot,
    floorY,
    maxAniso,
    normalMatFront,
    normalMatDouble,
    meshEntries,
    onAssetLoaded,
    loadingManager,
    deferSlippers = false,
  } = opts;

  const group = new THREE.Group();
  group.name = 'CornerPropsGroup';
  roomRoot.add(group);

  let disposed = false;
  const disposables: Array<{ dispose: () => void }> = [];
  const addedEntries: MeshNormalEntry[] = [];

  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const registerMesh = (
    mesh: THREE.Mesh,
    options?: { doubleSided?: boolean; castShadow?: boolean },
  ) => {
    mesh.castShadow = options?.castShadow ?? true;
    mesh.receiveShadow = true;

    const isArr = Array.isArray(mesh.material);
    const litMats = isArr
      ? (mesh.material as THREE.Material[])
      : [mesh.material as THREE.Material];
    const nMat = options?.doubleSided ? normalMatDouble : normalMatFront;
    const normalMats = litMats.map(() => nMat);
    const entry: MeshNormalEntry = { mesh, isArray: isArr, litMats, normalMats };
    meshEntries.push(entry);
    addedEntries.push(entry);
  };

  // Shared tactile materials calibrated to Mita's pastel cel-shaded lighting
  const birchTex = track(createWoodGrainTexture('#edd1b6', '#c69a74', maxAniso));
  const walnutTex = track(createWoodGrainTexture('#9c6e50', '#6d4730', maxAniso));
  const linenTex = track(createWovenFabricTexture('#d4d2e8', '#8a86b3', maxAniso));

  const birchMat = track(
    new THREE.MeshLambertMaterial({
      name: 'props_birch_wood',
      map: birchTex,
      color: linearHex(0xffffff),
      emissive: linearHex(0x4a3121),
      emissiveIntensity: 0.16,
    }),
  );
  const walnutMat = track(
    new THREE.MeshLambertMaterial({
      name: 'props_walnut_wood',
      map: walnutTex,
      color: linearHex(0xffffff),
      emissive: linearHex(0x362015),
      emissiveIntensity: 0.14,
    }),
  );
  const creamCabinetMat = track(
    new THREE.MeshLambertMaterial({
      name: 'props_cream_panel',
      color: linearHex(0xf5ece6),
      emissive: linearHex(0x4a3b38),
      emissiveIntensity: 0.16,
    }),
  );
  const brassMat = track(
    new THREE.MeshLambertMaterial({
      name: 'props_brushed_brass',
      color: linearHex(0xdcb872),
      emissive: linearHex(0x4a3818),
      emissiveIntensity: 0.18,
    }),
  );
  const chromeMat = track(
    new THREE.MeshLambertMaterial({
      name: 'props_silver_chrome',
      color: linearHex(0xd2d8e0),
      emissive: linearHex(0x3a404a),
      emissiveIntensity: 0.18,
    }),
  );
  const cushionMat = track(
    new THREE.MeshLambertMaterial({
      name: 'props_lavender_linen',
      map: linenTex,
      color: linearHex(0xffffff),
      emissive: linearHex(0x3c3859),
      emissiveIntensity: 0.18,
    }),
  );

  // ============================================================================
  // 1. LOW VINYL / RECORD CABINET (Below Aircon at Z = -0.10, clean top surface)
  // ============================================================================
  const cabinetGroup = new THREE.Group();
  cabinetGroup.name = 'VinylRecordCabinetGroup';
  cabinetGroup.position.set(2.435, floorY, -0.10);
  group.add(cabinetGroup);

  const cabD = 0.37;
  const cabW = 0.84;
  const legH = 0.14;
  const bodyH = 0.56;
  const totalCabH = legH + bodyH;
  const panelT = 0.022;

  const tempGeosToDispose: THREE.BufferGeometry[] = [];
  const trackTempGeo = <T extends THREE.BufferGeometry>(geo: T): T => {
    tempGeosToDispose.push(geo);
    return geo;
  };

  const legUpperGeo = trackTempGeo(new THREE.CylinderGeometry(0.017, 0.012, legH - 0.024, 12));
  const legBrassGeo = trackTempGeo(new THREE.CylinderGeometry(0.012, 0.010, 0.026, 12));
  const legOffsets: Array<[number, number, number, number]> = [
    [-cabD * 0.5 + 0.045, -cabW * 0.5 + 0.055, 0.06, -0.06],
    [cabD * 0.5 - 0.045, -cabW * 0.5 + 0.055, -0.06, -0.06],
    [-cabD * 0.5 + 0.045, cabW * 0.5 - 0.055, 0.06, 0.06],
    [cabD * 0.5 - 0.045, cabW * 0.5 - 0.055, -0.06, 0.06],
  ];
  for (let i = 0; i < legOffsets.length; i++) {
    const [lx, lz, rx, rz] = legOffsets[i];
    const legPivot = new THREE.Group();
    legPivot.position.set(lx, 0, lz);
    legPivot.rotation.set(rx, 0, rz);

    const upper = new THREE.Mesh(legUpperGeo, birchMat);
    upper.position.y = 0.025 + (legH - 0.024) * 0.5;
    legPivot.add(upper);

    const ferrule = new THREE.Mesh(legBrassGeo, brassMat);
    ferrule.position.y = 0.013;
    legPivot.add(ferrule);

    cabinetGroup.add(legPivot);
  }

  const addBox = (
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    px: number,
    py: number,
    pz: number,
    mat: THREE.Material,
    name: string,
    vertexColorHex?: number,
  ) => {
    const geo = trackTempGeo(new THREE.BoxGeometry(w, h, d));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.position.set(px, py, pz);
    if (vertexColorHex !== undefined) {
      mesh.userData.vertexColorHex = vertexColorHex;
    }
    parent.add(mesh);
    return mesh;
  };

  addBox(cabinetGroup, cabD, panelT, cabW, 0, legH + panelT * 0.5, 0, birchMat, 'cab_bottom');
  addBox(cabinetGroup, cabD, panelT, cabW, 0, totalCabH - panelT * 0.5, 0, birchMat, 'cab_top');
  addBox(
    cabinetGroup,
    cabD,
    bodyH - panelT * 2,
    panelT,
    0,
    legH + bodyH * 0.5,
    -cabW * 0.5 + panelT * 0.5,
    birchMat,
    'cab_side_l',
  );
  addBox(
    cabinetGroup,
    cabD,
    bodyH - panelT * 2,
    panelT,
    0,
    legH + bodyH * 0.5,
    cabW * 0.5 - panelT * 0.5,
    birchMat,
    'cab_side_r',
  );
  const divZ = 0.04;
  addBox(
    cabinetGroup,
    cabD - 0.014,
    bodyH - panelT * 2,
    0.018,
    0.005,
    legH + bodyH * 0.5,
    divZ,
    birchMat,
    'cab_divider',
  );
  addBox(
    cabinetGroup,
    0.014,
    bodyH - panelT * 2,
    cabW - panelT * 2,
    cabD * 0.5 - 0.007,
    legH + bodyH * 0.5,
    0,
    walnutMat,
    'cab_back',
  );

  const rightMidZ = (divZ + cabW * 0.5 - panelT) * 0.5;
  const rightBayW = cabW * 0.5 - panelT - divZ - 0.01;
  addBox(
    cabinetGroup,
    cabD - 0.02,
    0.018,
    rightBayW,
    0.004,
    legH + 0.27,
    rightMidZ,
    birchMat,
    'cab_right_shelf',
  );
  addBox(
    cabinetGroup,
    0.018,
    0.242,
    rightBayW - 0.006,
    -cabD * 0.5 + 0.011,
    legH + 0.022 + 0.123,
    rightMidZ,
    creamCabinetMat,
    'cab_right_door',
  );

  const knobGeo = trackTempGeo(new THREE.CylinderGeometry(0.009, 0.009, 0.014, 12));
  knobGeo.rotateZ(Math.PI / 2);
  const knobMesh = new THREE.Mesh(knobGeo, brassMat);
  knobMesh.position.set(-cabD * 0.5 - 0.004, legH + 0.21, rightMidZ - rightBayW * 0.34);
  cabinetGroup.add(knobMesh);

  // 18 Colorful standing 12" Vinyl Record Sleeves in the left bay (batched via vertex colors)
  const sleevePalette = [
    0xf2b5c8, 0xc3c6ea, 0xf6dfc2, 0xb8decb, 0xd8bee8, 0xe8998d,
    0xa9c8e8, 0xf4ece4, 0xd9a7c7, 0xc8dab8, 0xf0c99a, 0xb4b8dc,
  ];
  const sleeveBatchMat = track(
    new THREE.MeshLambertMaterial({
      name: 'props_vinyl_sleeves',
      color: 0xffffff,
      vertexColors: true,
      emissive: linearHex(0x28202c),
      emissiveIntensity: 0.14,
    }),
  );
  const sleeveGeo = trackTempGeo(new THREE.BoxGeometry(0.31, 0.315, 0.0075));
  const spineGeo = trackTempGeo(new THREE.BoxGeometry(0.004, 0.313, 0.0078));
  const spineMat = track(
    new THREE.MeshLambertMaterial({
      color: linearHex(0xf8f4f0),
      emissive: linearHex(0x453d40),
      emissiveIntensity: 0.14,
    }),
  );

  const rodGeo = trackTempGeo(new THREE.CylinderGeometry(0.004, 0.004, 0.33, 8));
  const rodMesh = new THREE.Mesh(rodGeo, chromeMat);
  rodMesh.position.set(0.0, legH + panelT + 0.165, -0.09);
  cabinetGroup.add(rodMesh);

  for (let i = 0; i < 18; i++) {
    const zPos = -0.378 + i * 0.0155 + (i > 11 ? 0.03 : 0);
    const lean = i < 12 ? (i % 5 === 0 ? -0.04 : -0.01) : 0.045;
    const sleeveHolder = new THREE.Group();
    sleeveHolder.position.set(0.008 + ((i * 7) % 5) * 0.004, legH + panelT + 0.158, zPos);
    sleeveHolder.rotation.x = lean;

    const sleeve = new THREE.Mesh(sleeveGeo, sleeveBatchMat);
    sleeve.userData.vertexColorHex = sleevePalette[i % sleevePalette.length];
    sleeveHolder.add(sleeve);

    const spine = new THREE.Mesh(spineGeo, spineMat);
    spine.position.x = -0.155;
    sleeveHolder.add(spine);

    cabinetGroup.add(sleeveHolder);
  }

  // Open upper-right cubby props: stacked hardcover books + mini ceramic succulent planter
  const cubbyFloorY = legH + 0.279;
  const bookColors = [0xd6b4e0, 0x9eb8de, 0xf2c6b6];
  const bookBatchMat = track(
    new THREE.MeshLambertMaterial({
      name: 'props_cubby_books',
      color: 0xffffff,
      vertexColors: true,
      emissive: linearHex(0x2c2233),
      emissiveIntensity: 0.15,
    }),
  );
  for (let b = 0; b < 3; b++) {
    const bw = 0.20 - b * 0.015;
    const bd = 0.15 - b * 0.008;
    const bh = 0.026;
    addBox(
      cabinetGroup,
      bd,
      bh,
      bw,
      -0.01,
      cubbyFloorY + bh * 0.5 + b * bh,
      rightMidZ - 0.045,
      bookBatchMat,
      `cab_book_${b}`,
      bookColors[b],
    );
  }

  const potGeo = trackTempGeo(new THREE.CylinderGeometry(0.042, 0.032, 0.068, 14));
  const potMesh = new THREE.Mesh(potGeo, creamCabinetMat);
  potMesh.position.set(-0.02, cubbyFloorY + 0.034, rightMidZ + 0.105);
  cabinetGroup.add(potMesh);

  const leafMat = track(
    new THREE.MeshLambertMaterial({
      color: linearHex(0x88b88a),
      emissive: linearHex(0x203824),
      emissiveIntensity: 0.18,
      side: THREE.DoubleSide,
    }),
  );
  const leafGeo = trackTempGeo(new THREE.ConeGeometry(0.018, 0.055, 6));
  for (let l = 0; l < 6; l++) {
    const ang = (l / 6) * Math.PI * 2;
    const leaf = new THREE.Mesh(leafGeo, leafMat);
    leaf.position.set(
      -0.02 + Math.cos(ang) * 0.014,
      cubbyFloorY + 0.082,
      rightMidZ + 0.105 + Math.sin(ang) * 0.014,
    );
    leaf.rotation.z = -Math.cos(ang) * 0.55;
    leaf.rotation.x = Math.sin(ang) * 0.55;
    leaf.userData.doubleSided = true;
    cabinetGroup.add(leaf);
  }

  // ============================================================================
  // 1B. CHESSBOARD + MESSY CARDS ON TOP OF VINYL CABINET (Y = totalCabH = 0.70)
  // ============================================================================
  const chessTopSurfaceMat = track(
    new THREE.MeshLambertMaterial({
      name: 'props_chess_surface',
      map: track(createChessboardTexture(maxAniso)),
      color: linearHex(0xffffff),
      emissive: linearHex(0x2a1d17),
      emissiveIntensity: 0.14,
    }),
  );
  const ivoryPieceMat = track(
    new THREE.MeshLambertMaterial({
      name: 'props_chess_ivory',
      color: linearHex(0xf7efe2),
      emissive: linearHex(0x4b4137),
      emissiveIntensity: 0.16,
    }),
  );
  const darkPieceMat = track(
    new THREE.MeshLambertMaterial({
      name: 'props_chess_espresso',
      color: linearHex(0x3a2a2b),
      emissive: linearHex(0x211618),
      emissiveIntensity: 0.15,
    }),
  );
  const cardAtlasMat = track(
    new THREE.MeshLambertMaterial({
      name: 'props_messy_cards',
      map: track(createPlayingCardAtlasTexture(maxAniso)),
      color: linearHex(0xffffff),
      emissive: linearHex(0x2c2225),
      emissiveIntensity: 0.15,
    }),
  );

  const chessGroup = new THREE.Group();
  chessGroup.name = 'CabinetChessboardGroup';
  chessGroup.position.set(-0.005, totalCabH, -0.155);
  chessGroup.rotation.y = 0.045;
  cabinetGroup.add(chessGroup);

  const boardSize = 0.288;
  const boardThick = 0.014;
  addBox(chessGroup, boardSize, boardThick, boardSize, 0, boardThick * 0.5, 0, walnutMat, 'chess_frame');
  addBox(chessGroup, 0.244, 0.002, 0.244, 0, boardThick + 0.0005, 0, brassMat, 'chess_inlay');
  addBox(chessGroup, 0.236, 0.002, 0.236, 0, boardThick + 0.0015, 0, chessTopSurfaceMat, 'chess_grid');

  const chessPlayY = boardThick + 0.0025;
  const sqPitch = 0.236 / 8;

  // Shared sculpted Staunton chess piece geometries (all bottom-centered at y = 0)
  const normalizeForMerge = (geo: THREE.BufferGeometry): THREE.BufferGeometry => {
    const out = geo.index ? geo.toNonIndexed() : geo.clone();
    if (!out.getAttribute('normal')) {
      out.computeVertexNormals();
    }
    if (!out.getAttribute('uv')) {
      const count = out.getAttribute('position').count;
      out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    return out;
  };

  const buildLatheGeo = (profile: ReadonlyArray<readonly [number, number]>, segs = 16) => {
    const pts = profile.map(([r, y]) => new THREE.Vector2(r, y));
    return new THREE.LatheGeometry(pts, segs);
  };

  const mergePieceParts = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
    const normalized = parts.map((p) => {
      const n = normalizeForMerge(p);
      p.dispose();
      return n;
    });
    const merged = mergeGeometries(normalized, false);
    for (let i = 0; i < normalized.length; i++) {
      normalized[i].dispose();
    }
    if (!merged) {
      throw new Error('Failed to merge sculpted chess piece geometry');
    }
    return trackTempGeo(merged);
  };

  // 1. Staunton Pawn (height 0.0285m, base r = 0.0080m)
  const pPawnGeo = mergePieceParts([
    buildLatheGeo([
      [0.0, 0.0],
      [0.0080, 0.0],
      [0.0080, 0.0020],
      [0.0072, 0.0032],
      [0.0056, 0.0044],
      [0.0062, 0.0054],
      [0.0050, 0.0068],
      [0.0038, 0.0115],
      [0.0030, 0.0162],
      [0.0048, 0.0174],
      [0.0048, 0.0184],
      [0.0029, 0.0193],
      [0.0041, 0.0205],
      [0.0048, 0.0226],
      [0.0046, 0.0250],
      [0.0035, 0.0270],
      [0.0018, 0.0282],
      [0.0, 0.0285],
    ]),
  ]);

  // 2. Staunton Rook with crenellated parapet battlements (height 0.0330m, base r = 0.0090m)
  const rookParts: THREE.BufferGeometry[] = [
    buildLatheGeo([
      [0.0, 0.0],
      [0.0090, 0.0],
      [0.0090, 0.0024],
      [0.0081, 0.0038],
      [0.0064, 0.0052],
      [0.0070, 0.0062],
      [0.0059, 0.0078],
      [0.0052, 0.0145],
      [0.0046, 0.0218],
      [0.0061, 0.0230],
      [0.0055, 0.0242],
      [0.0069, 0.0256],
      [0.0069, 0.0286],
      [0.0046, 0.0286],
      [0.0046, 0.0274],
      [0.0, 0.0274],
    ]),
  ];
  for (let b = 0; b < 6; b++) {
    const ang = (b / 6) * Math.PI * 2;
    const merlon = new THREE.BoxGeometry(0.0026, 0.0046, 0.0024);
    merlon.rotateY(-ang);
    merlon.translate(Math.cos(ang) * 0.0056, 0.0307, Math.sin(ang) * 0.0056);
    rookParts.push(merlon);
  }
  const pRookGeo = mergePieceParts(rookParts);

  // 3. Staunton Knight with turned pedestal + beveled sculpted horse head (height 0.0352m, base r = 0.0092m)
  const knightShape = new THREE.Shape();
  knightShape.moveTo(-0.0054, 0.0074);
  knightShape.lineTo(0.0052, 0.0074);
  knightShape.bezierCurveTo(0.0060, 0.0118, 0.0044, 0.0166, 0.0026, 0.0204);
  knightShape.quadraticCurveTo(0.0056, 0.0198, 0.0084, 0.0188);
  knightShape.quadraticCurveTo(0.0099, 0.0196, 0.0093, 0.0222);
  knightShape.quadraticCurveTo(0.0072, 0.0258, 0.0045, 0.0294);
  knightShape.lineTo(0.0024, 0.0352);
  knightShape.lineTo(-0.0005, 0.0322);
  knightShape.bezierCurveTo(-0.0054, 0.0316, -0.0084, 0.0242, -0.0074, 0.0158);
  knightShape.quadraticCurveTo(-0.0066, 0.0110, -0.0054, 0.0074);
  const knightExtrudeDepth = 0.0052;
  const knightHeadGeo = new THREE.ExtrudeGeometry(knightShape, {
    depth: knightExtrudeDepth,
    bevelEnabled: true,
    bevelThickness: 0.0016,
    bevelSize: 0.0012,
    bevelSegments: 2,
    curveSegments: 10,
  });
  knightHeadGeo.translate(0, 0, -knightExtrudeDepth * 0.5);
  // Rotate so 2D +X (muzzle forward) points along local +Z and thickness is symmetrical along X
  knightHeadGeo.rotateY(-Math.PI * 0.5);
  const pKnightGeo = mergePieceParts([
    buildLatheGeo([
      [0.0, 0.0],
      [0.0092, 0.0],
      [0.0092, 0.0024],
      [0.0082, 0.0038],
      [0.0064, 0.0054],
      [0.0071, 0.0068],
      [0.0065, 0.0086],
      [0.0, 0.0086],
    ]),
    knightHeadGeo,
  ]);

  // 4. Staunton Bishop with teardrop mitre + top finial pip (height 0.0392m, base r = 0.0092m)
  const pBishopGeo = mergePieceParts([
    buildLatheGeo([
      [0.0, 0.0],
      [0.0092, 0.0],
      [0.0092, 0.0024],
      [0.0081, 0.0039],
      [0.0062, 0.0054],
      [0.0068, 0.0065],
      [0.0054, 0.0082],
      [0.0040, 0.0155],
      [0.0033, 0.0212],
      [0.0058, 0.0226],
      [0.0058, 0.0238],
      [0.0034, 0.0249],
      [0.0051, 0.0272],
      [0.0059, 0.0300],
      [0.0052, 0.0330],
      [0.0032, 0.0354],
      [0.0015, 0.0365],
      [0.0022, 0.0376],
      [0.0018, 0.0387],
      [0.0, 0.0392],
    ]),
  ]);

  // 5. Staunton Queen with flared coronet + rim pearls + orb finial (height 0.0438m, base r = 0.0100m)
  const queenParts: THREE.BufferGeometry[] = [
    buildLatheGeo([
      [0.0, 0.0],
      [0.0100, 0.0],
      [0.0100, 0.0026],
      [0.0089, 0.0042],
      [0.0068, 0.0058],
      [0.0075, 0.0070],
      [0.0060, 0.0088],
      [0.0045, 0.0170],
      [0.0036, 0.0254],
      [0.0066, 0.0268],
      [0.0066, 0.0282],
      [0.0038, 0.0294],
      [0.0052, 0.0332],
      [0.0070, 0.0376],
      [0.0058, 0.0384],
      [0.0042, 0.0396],
      [0.0018, 0.0404],
      [0.0027, 0.0418],
      [0.0022, 0.0432],
      [0.0, 0.0438],
    ]),
  ];
  for (let p = 0; p < 8; p++) {
    const ang = (p / 8) * Math.PI * 2;
    const pearl = new THREE.SphereGeometry(0.0014, 7, 6);
    pearl.translate(Math.cos(ang) * 0.0063, 0.0386, Math.sin(ang) * 0.0063);
    queenParts.push(pearl);
  }
  const pQueenGeo = mergePieceParts(queenParts);

  // 6. Staunton King with flared imperial crown + seated royal cross (height 0.0492m, base r = 0.0106m)
  const kingCrossV = new THREE.BoxGeometry(0.0024, 0.0082, 0.0024);
  kingCrossV.translate(0, 0.0451, 0);
  const kingCrossH = new THREE.BoxGeometry(0.0066, 0.0022, 0.0024);
  kingCrossH.translate(0, 0.0462, 0);
  const pKingGeo = mergePieceParts([
    buildLatheGeo([
      [0.0, 0.0],
      [0.0106, 0.0],
      [0.0106, 0.0028],
      [0.0094, 0.0045],
      [0.0072, 0.0062],
      [0.0080, 0.0075],
      [0.0064, 0.0094],
      [0.0048, 0.0185],
      [0.0039, 0.0276],
      [0.0072, 0.0292],
      [0.0072, 0.0306],
      [0.0042, 0.0320],
      [0.0058, 0.0358],
      [0.0073, 0.0394],
      [0.0056, 0.0408],
      [0.0024, 0.0414],
      [0.0, 0.0415],
    ]),
    kingCrossV,
    kingCrossH,
  ]);

  type ChessPieceKind = 'pawn' | 'rook' | 'knight' | 'bishop' | 'queen' | 'king';
  const pieceGeos: Record<ChessPieceKind, THREE.BufferGeometry> = {
    pawn: pPawnGeo,
    rook: pRookGeo,
    knight: pKnightGeo,
    bishop: pBishopGeo,
    queen: pQueenGeo,
    king: pKingGeo,
  };

  const placeChessPiece = (
    parent: THREE.Object3D,
    kind: ChessPieceKind,
    mat: THREE.Material,
    px: number,
    py: number,
    pz: number,
    rotY = 0,
    tiltZ = 0,
  ) => {
    const mesh = new THREE.Mesh(pieceGeos[kind], mat);
    mesh.position.set(px, py, pz);
    mesh.rotation.set(0, rotY, tiltZ);
    parent.add(mesh);
  };

  // Place a natural mid-game position across the 8x8 board (White on -X side, Black on +X side)
  const boardPieces: Array<[ChessPieceKind, 'w' | 'b', number, number, number]> = [
    ['king', 'w', 0, 6, 0.1],
    ['rook', 'w', 0, 5, 0],
    ['rook', 'w', 0, 2, 0.2],
    ['queen', 'w', 2, 3, -0.1],
    ['bishop', 'w', 2, 4, 0],
    ['knight', 'w', 3, 5, Math.PI * 0.5],
    ['pawn', 'w', 1, 0, 0],
    ['pawn', 'w', 1, 5, 0],
    ['pawn', 'w', 1, 6, 0],
    ['pawn', 'w', 2, 2, 0],
    ['pawn', 'w', 3, 3, 0],
    ['king', 'b', 7, 6, -0.15],
    ['rook', 'b', 7, 3, 0],
    ['queen', 'b', 5, 2, 0.1],
    ['bishop', 'b', 6, 6, 0],
    ['knight', 'b', 4, 4, -Math.PI * 0.5],
    ['pawn', 'b', 6, 0, 0],
    ['pawn', 'b', 6, 5, 0],
    ['pawn', 'b', 5, 6, 0],
    ['pawn', 'b', 4, 3, 0],
    ['pawn', 'b', 5, 1, 0],
  ];

  for (const [kind, side, rowX, colZ, rotY] of boardPieces) {
    const px = (rowX - 3.5) * sqPitch;
    const pz = (colZ - 3.5) * sqPitch;
    placeChessPiece(
      chessGroup,
      kind,
      side === 'w' ? ivoryPieceMat : darkPieceMat,
      px,
      chessPlayY,
      pz,
      rotY,
    );
  }

  // Three captured pieces sitting neatly in the open strip between chessboard (Z <= -0.005) and cards (Z >= 0.066)
  // Zero overlaps: standing dark pawn, fallen ivory pawn resting flush on the wood, standing ivory knight
  placeChessPiece(cabinetGroup, 'pawn', darkPieceMat, -0.118, totalCabH, 0.028, 0.4);
  const fallenPawnTiltZ = Math.PI * 0.5 + Math.atan2(0.0080 - 0.0048, 0.0235);
  const fallenPawnLiftY = 0.0080 * Math.sin(fallenPawnTiltZ);
  placeChessPiece(
    cabinetGroup,
    'pawn',
    ivoryPieceMat,
    -0.048,
    totalCabH + fallenPawnLiftY,
    0.036,
    0.42,
    fallenPawnTiltZ,
  );
  placeChessPiece(cabinetGroup, 'knight', ivoryPieceMat, 0.098, totalCabH, 0.032, 1.15);

  // Messy scattered playing cards on the +Z side of the cabinet top (Z = +0.05..+0.36)
  type CardTile = 'aceSpades' | 'queenHearts' | 'kingDiamonds' | 'back';
  const createCardGeo = (w: number, t: number, d: number, tile: CardTile) => {
    const geo = trackTempGeo(new THREE.BoxGeometry(w, t, d));
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    const col = tile === 'aceSpades' || tile === 'kingDiamonds' ? 0 : 1;
    const row = tile === 'aceSpades' || tile === 'queenHearts' ? 0 : 1;
    const uMin = col * 0.5 + 0.008;
    const uMax = (col + 1) * 0.5 - 0.008;
    const vMax = row === 0 ? 1.0 - 0.008 : 0.5 - 0.008;
    const vMin = row === 0 ? 0.5 + 0.008 : 0.008;

    for (let i = 0; i < uv.count; i++) {
      // Indices 8..11 = +Y top face, 12..15 = -Y bottom face; side rims sample cream border
      if (i >= 8 && i < 16) {
        const u = uv.getX(i);
        const v = uv.getY(i);
        uv.setXY(i, uMin + u * (uMax - uMin), vMin + v * (vMax - vMin));
      } else {
        uv.setXY(i, 0.02, 0.98);
      }
    }
    uv.needsUpdate = true;
    return geo;
  };

  const cardW = 0.056;
  const cardD = 0.082;
  const cardT = 0.0014;
  const messyCards: Array<{
    x: number;
    z: number;
    rotY: number;
    layer: number;
    tile: CardTile;
    tiltX?: number;
    tiltZ?: number;
  }> = [
    // Messy tilted mini-deck stack near (+0.23 Z)
    { x: -0.028, z: 0.235, rotY: 0.14, layer: 0, tile: 'back' },
    { x: -0.022, z: 0.242, rotY: 0.28, layer: 1, tile: 'back' },
    { x: -0.031, z: 0.228, rotY: 0.02, layer: 2, tile: 'back' },
    { x: -0.018, z: 0.248, rotY: 0.45, layer: 3, tile: 'kingDiamonds' },
    // Loose scattered & overlapping messy cards across the cabinet top
    { x: -0.092, z: 0.115, rotY: -0.58, layer: 0, tile: 'aceSpades' },
    { x: -0.048, z: 0.142, rotY: 0.84, layer: 1, tile: 'back' },
    { x: 0.046, z: 0.118, rotY: -1.18, layer: 2, tile: 'queenHearts' },
    { x: 0.096, z: 0.175, rotY: 0.42, layer: 1, tile: 'back' },
    { x: -0.112, z: 0.278, rotY: 1.34, layer: 2, tile: 'queenHearts' },
    { x: -0.146, z: 0.195, rotY: -0.24, layer: 3, tile: 'back' },
    { x: 0.072, z: 0.305, rotY: -0.76, layer: 1, tile: 'aceSpades' },
    { x: 0.012, z: 0.338, rotY: 1.05, layer: 2, tile: 'back' },
    { x: -0.068, z: 0.352, rotY: -0.38, layer: 4, tile: 'kingDiamonds' },
  ];

  for (let i = 0; i < messyCards.length; i++) {
    const c = messyCards[i];
    const geo = createCardGeo(cardW, cardT, cardD, c.tile);
    const cardMesh = new THREE.Mesh(geo, cardAtlasMat);
    cardMesh.name = `cab_messy_card_${i}`;
    cardMesh.position.set(c.x, totalCabH + cardT * 0.5 + c.layer * 0.0016, c.z);
    cardMesh.rotation.set(c.tiltX ?? 0, c.rotY, c.tiltZ ?? 0);
    cabinetGroup.add(cardMesh);
  }

  // ============================================================================
  // 1C. SLEEK TOWER FAN IN CORNER NEAR COMPUTER DESK (X = -2.10, Z = -2.12)
  // ============================================================================
  const towerFanGroup = new THREE.Group();
  towerFanGroup.name = 'CornerTowerFanGroup';
  towerFanGroup.position.set(-2.10, floorY, -2.12);
  towerFanGroup.rotation.y = Math.PI * 0.24;
  group.add(towerFanGroup);

  const fanDarkMat = track(
    new THREE.MeshLambertMaterial({
      name: 'props_fan_charcoal',
      color: linearHex(0x2d303a),
      emissive: linearHex(0x161820),
      emissiveIntensity: 0.18,
    }),
  );
  const fanGrilleMat = track(
    new THREE.MeshLambertMaterial({
      name: 'props_fan_grille',
      map: track(createTowerFanGrilleTexture(maxAniso)),
      color: linearHex(0xffffff),
      emissive: linearHex(0x1d262b),
      emissiveIntensity: 0.22,
    }),
  );
  const fanTopCapMat = track(
    new THREE.MeshLambertMaterial({
      name: 'props_fan_top_cap',
      map: track(createTowerFanTopCapTexture(maxAniso)),
      color: linearHex(0xffffff),
      emissive: linearHex(0x1e282d),
      emissiveIntensity: 0.22,
    }),
  );

  // Weighted base ring + stepped cream plinth + metallic collar
  const fanRubberBase = new THREE.Mesh(
    trackTempGeo(new THREE.CylinderGeometry(0.136, 0.138, 0.012, 24)),
    fanDarkMat,
  );
  fanRubberBase.position.y = 0.006;
  towerFanGroup.add(fanRubberBase);

  const fanPlinth = new THREE.Mesh(
    trackTempGeo(new THREE.CylinderGeometry(0.118, 0.133, 0.026, 24)),
    creamCabinetMat,
  );
  fanPlinth.position.y = 0.025;
  towerFanGroup.add(fanPlinth);

  const fanCollarRing = new THREE.Mesh(
    trackTempGeo(new THREE.CylinderGeometry(0.084, 0.090, 0.014, 24)),
    chromeMat,
  );
  fanCollarRing.position.y = 0.045;
  towerFanGroup.add(fanCollarRing);

  const fanLowerNeck = new THREE.Mesh(
    trackTempGeo(new THREE.CylinderGeometry(0.079, 0.082, 0.042, 24)),
    fanDarkMat,
  );
  fanLowerNeck.position.y = 0.073;
  towerFanGroup.add(fanLowerNeck);

  // Tall sleek vertical tower column
  const fanBody = new THREE.Mesh(
    trackTempGeo(new THREE.CylinderGeometry(0.074, 0.080, 0.80, 24)),
    creamCabinetMat,
  );
  fanBody.position.y = 0.494;
  towerFanGroup.add(fanBody);

  // Front air exhaust bezel + vertical louver grille bay facing +Z in fanGroup space
  const fanGrilleBezel = new THREE.Mesh(
    trackTempGeo(new THREE.BoxGeometry(0.078, 0.72, 0.020)),
    fanDarkMat,
  );
  fanGrilleBezel.position.set(0, 0.495, 0.068);
  towerFanGroup.add(fanGrilleBezel);

  const fanGrilleInset = new THREE.Mesh(
    trackTempGeo(new THREE.BoxGeometry(0.066, 0.69, 0.006)),
    fanGrilleMat,
  );
  fanGrilleInset.position.set(0, 0.495, 0.077);
  towerFanGroup.add(fanGrilleInset);

  // Upper chrome ring, cap crown, capacitive touch pad, and rear carry grip
  const fanTopRing = new THREE.Mesh(
    trackTempGeo(new THREE.CylinderGeometry(0.0755, 0.0755, 0.010, 24)),
    chromeMat,
  );
  fanTopRing.position.y = 0.899;
  towerFanGroup.add(fanTopRing);

  const fanTopCrown = new THREE.Mesh(
    trackTempGeo(new THREE.CylinderGeometry(0.068, 0.074, 0.036, 24)),
    creamCabinetMat,
  );
  fanTopCrown.position.y = 0.922;
  towerFanGroup.add(fanTopCrown);

  const fanTopPad = new THREE.Mesh(
    trackTempGeo(new THREE.CylinderGeometry(0.052, 0.052, 0.004, 24)),
    fanTopCapMat,
  );
  fanTopPad.position.y = 0.941;
  towerFanGroup.add(fanTopPad);

  const fanRearGrip = new THREE.Mesh(
    trackTempGeo(new THREE.BoxGeometry(0.044, 0.060, 0.014)),
    fanDarkMat,
  );
  fanRearGrip.position.set(0, 0.835, -0.072);
  towerFanGroup.add(fanRearGrip);

  // ============================================================================
  // 2. ENTRYWAY SLIPPER BENCH BENEATH WALL MIRROR (X = 1.76, Z = 2.22)
  // ============================================================================
  const benchGroup = new THREE.Group();
  benchGroup.name = 'EntrywayShoeBenchGroup';
  benchGroup.position.set(1.76, floorY, 2.22);
  group.add(benchGroup);

  const benchW = 0.76;
  const benchD = 0.32;
  const frameH = 0.37;

  const bLegGeo = trackTempGeo(new THREE.BoxGeometry(0.034, frameH - 0.016, 0.034));
  const bTipGeo = trackTempGeo(new THREE.BoxGeometry(0.036, 0.018, 0.036));
  const bxOff = benchW * 0.5 - 0.034;
  const bzOff = benchD * 0.5 - 0.034;
  for (const [lx, lz] of [
    [-bxOff, -bzOff],
    [bxOff, -bzOff],
    [-bxOff, bzOff],
    [bxOff, bzOff],
  ]) {
    const leg = new THREE.Mesh(bLegGeo, birchMat);
    leg.position.set(lx, 0.018 + (frameH - 0.016) * 0.5, lz);
    benchGroup.add(leg);

    const tip = new THREE.Mesh(bTipGeo, brassMat);
    tip.position.set(lx, 0.009, lz);
    benchGroup.add(tip);
  }

  addBox(benchGroup, benchW - 0.06, 0.038, 0.022, 0, frameH - 0.038, -bzOff, birchMat, 'bench_apron_f');
  addBox(benchGroup, benchW - 0.06, 0.038, 0.022, 0, frameH - 0.038, bzOff, birchMat, 'bench_apron_b');
  addBox(benchGroup, 0.022, 0.038, benchD - 0.06, -bxOff, frameH - 0.038, 0, birchMat, 'bench_apron_l');
  addBox(benchGroup, 0.022, 0.038, benchD - 0.06, bxOff, frameH - 0.038, 0, birchMat, 'bench_apron_r');
  addBox(benchGroup, benchW, 0.022, benchD, 0, frameH - 0.011, 0, birchMat, 'bench_top_board');

  const rackY = 0.105;
  addBox(benchGroup, 0.022, 0.022, benchD - 0.06, -bxOff, rackY, 0, birchMat, 'bench_rack_rail_l');
  addBox(benchGroup, 0.022, 0.022, benchD - 0.06, bxOff, rackY, 0, birchMat, 'bench_rack_rail_r');
  const slatCount = 5;
  for (let s = 0; s < slatCount; s++) {
    const sz = -0.105 + s * (0.21 / (slatCount - 1));
    addBox(
      benchGroup,
      benchW - 0.056,
      0.012,
      0.028,
      0,
      rackY + 0.014,
      sz,
      birchMat,
      `bench_slat_${s}`,
    );
  }
  const rackSurfaceY = rackY + 0.020;

  // Plush tufted lavender-linen seat cushion (clean top with zero tray)
  const cushionShape = createRoundedBoxShape(benchW - 0.024, benchD - 0.024, 0.028);
  const cushionGeo = track(
    new THREE.ExtrudeGeometry(cushionShape, {
      depth: 0.048,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.010,
      bevelSegments: 3,
    }),
  );
  cushionGeo.rotateX(-Math.PI / 2);
  const cushionMesh = new THREE.Mesh(cushionGeo, cushionMat);
  cushionMesh.position.y = frameH + 0.010;
  cushionMesh.userData.skipBatch = true;
  registerMesh(cushionMesh);
  benchGroup.add(cushionMesh);

  const tuftGeo = trackTempGeo(new THREE.CylinderGeometry(0.011, 0.011, 0.006, 12));
  for (const tx of [-0.21, 0, 0.21]) {
    const tuft = new THREE.Mesh(tuftGeo, sleeveBatchMat);
    tuft.position.set(tx, frameH + 0.069, 0);
    tuft.userData.vertexColorHex = sleevePalette[1];
    benchGroup.add(tuft);
  }

  // Merge all static procedural cabinet & bench meshes by shared material into ~9 draw calls
  group.updateMatrixWorld(true);
  const groupInvMatrix = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const relMatrix = new THREE.Matrix4();

  interface PropsMergeBucket {
    material: THREE.Material;
    doubleSided: boolean;
    geos: THREE.BufferGeometry[];
  }
  const propsBuckets = new Map<THREE.Material, PropsMergeBucket>();
  const batchedMeshes: THREE.Mesh[] = [];

  for (const container of [cabinetGroup, benchGroup, towerFanGroup]) {
    container.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh || m.userData.skipBatch) return;
      batchedMeshes.push(m);
    });
  }

  for (let i = 0; i < batchedMeshes.length; i++) {
    const m = batchedMeshes[i];
    const mat = m.material as THREE.Material;
    const baked = m.geometry.clone();
    relMatrix.multiplyMatrices(groupInvMatrix, m.matrixWorld);
    baked.applyMatrix4(relMatrix);

    const vHex = m.userData.vertexColorHex as number | undefined;
    if (vHex !== undefined) {
      const col = linearHex(vHex);
      const posAttr = baked.getAttribute('position');
      const colors = new Float32Array(posAttr.count * 3);
      for (let v = 0; v < posAttr.count; v++) {
        colors[v * 3] = col.r;
        colors[v * 3 + 1] = col.g;
        colors[v * 3 + 2] = col.b;
      }
      baked.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }

    let bucket = propsBuckets.get(mat);
    if (!bucket) {
      bucket = {
        material: mat,
        doubleSided: Boolean(m.userData.doubleSided),
        geos: [],
      };
      propsBuckets.set(mat, bucket);
    }
    bucket.geos.push(baked);
    m.parent?.remove(m);
  }

  // Remove now-empty helper pivots under cabinetGroup and towerFanGroup
  cabinetGroup.clear();
  group.remove(cabinetGroup);
  towerFanGroup.clear();
  group.remove(towerFanGroup);

  for (const bucket of propsBuckets.values()) {
    const hasNonIndexed = bucket.geos.some((g) => g.index === null);
    const hasIndexed = bucket.geos.some((g) => g.index !== null);
    const readyGeos =
      hasNonIndexed && hasIndexed
        ? bucket.geos.map((g) => {
            if (!g.index) return g;
            const nonIdx = g.toNonIndexed();
            g.dispose();
            return nonIdx;
          })
        : bucket.geos;
    const mergedGeo = mergeGeometries(readyGeos, false);
    for (let i = 0; i < readyGeos.length; i++) {
      readyGeos[i].dispose();
    }
    if (!mergedGeo) continue;
    track(mergedGeo);
    const mergedMesh = new THREE.Mesh(mergedGeo, bucket.material);
    mergedMesh.name = `corner_props_${bucket.material.name || 'batch'}`;
    registerMesh(mergedMesh, { doubleSided: bucket.doubleSided });
    group.add(mergedMesh);
  }

  for (let i = 0; i < tempGeosToDispose.length; i++) {
    tempGeosToDispose[i].dispose();
  }

  // Freeze static wooden cabinet and bench frames immediately
  group.updateMatrixWorld(true);
  group.traverse((obj) => {
    obj.matrixAutoUpdate = false;
  });

  // Load real free CC-BY open-source 3D slipper pairs onto the slatted bench rack
  let slippersLoaded = false;

  const loadOpenSourceSlipperPair = (
    loader: ReturnType<typeof createGltfLoader>,
    url: string,
    pairName: string,
    targetDepthZ: number,
    posX: number,
    posZ: number,
    rotY: number,
    pastelBrighten: boolean,
  ) => {
    loader.load(
      url,
      (gltf) => {
        if (disposed) return;
        const root = gltf.scene;
        root.name = pairName;

        root.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (!m.isMesh) return;
          const srcMats = Array.isArray(m.material) ? m.material : [m.material];
          const nextMats = srcMats.map((raw) => {
            const std = raw as THREE.MeshStandardMaterial;
            std.normalMap?.dispose();
            std.roughnessMap?.dispose();
            std.metalnessMap?.dispose();
            std.aoMap?.dispose();
            std.emissiveMap?.dispose();

            const map = std.map ?? null;
            if (map) {
              map.colorSpace = THREE.SRGBColorSpace;
              map.anisotropy = Math.min(maxAniso, 8);
              track(map);
            }

            // Gently brighten dark Poly vertex/material tones to harmonize with pastel anime lighting
            const baseCol = std.color ? std.color.clone() : new THREE.Color(0xffffff);
            if (pastelBrighten) {
              baseCol.lerp(new THREE.Color(0xf7d8eb), 0.35);
            }

            const lambert = track(
              new THREE.MeshLambertMaterial({
                name: std.name ? `${pairName}_${std.name}` : `${pairName}_mat`,
                map,
                color: baseCol,
                emissive: linearHex(pastelBrighten ? 0x523149 : 0x3b3036),
                emissiveIntensity: pastelBrighten ? 0.24 : 0.18,
                side: THREE.DoubleSide,
              }),
            );
            raw.dispose();
            return lambert;
          });

          m.material = Array.isArray(m.material) ? nextMats : nextMats[0];
          track(m.geometry);
        });

        const anchor = new THREE.Group();
        anchor.name = `${pairName}_anchor`;
        root.rotation.y = rotY;
        anchor.add(root);
        anchor.updateMatrixWorld(true);

        const rawBox = new THREE.Box3().setFromObject(anchor);
        const rawSize = new THREE.Vector3();
        rawBox.getSize(rawSize);
        const scale = targetDepthZ / Math.max(0.001, rawSize.z);
        root.scale.setScalar(scale);
        anchor.updateMatrixWorld(true);

        const scaledBox = new THREE.Box3().setFromObject(anchor);
        const scaledCenterX = (scaledBox.min.x + scaledBox.max.x) * 0.5;
        const scaledCenterZ = (scaledBox.min.z + scaledBox.max.z) * 0.5;

        anchor.position.set(
          posX - scaledCenterX,
          rackSurfaceY - scaledBox.min.y,
          posZ - scaledCenterZ,
        );
        anchor.updateMatrixWorld(true);
        anchor.traverse((obj) => {
          obj.matrixAutoUpdate = false;
          const m = obj as THREE.Mesh;
          if (m.isMesh && m.visible) {
            registerMesh(m, { doubleSided: true });
          }
        });

        if (opts.onPrepareProp) {
          void (async () => {
            await opts.onPrepareProp!(anchor);
            if (disposed) return;
            benchGroup.add(anchor);
            anchor.updateMatrixWorld(true);
            onAssetLoaded?.();
          })();
        } else {
          benchGroup.add(anchor);
          anchor.updateMatrixWorld(true);
          onAssetLoaded?.();
        }
      },
      undefined,
      (err) => {
        console.error(`Failed to load ${url}:`, err);
      },
    );
  };

  const loadSlippers = (slipperManager?: THREE.LoadingManager) => {
    if (slippersLoaded || disposed) return;
    slippersLoaded = true;
    const loader = createGltfLoader(slipperManager);

    // Left pair: Bunny Slippers by Jasmine Roberts (CC-BY), rotated Math.PI so toes & bunny faces point -Z
    loadOpenSourceSlipperPair(
      loader,
      BUNNY_SLIPPERS_GLB_URL,
      'bench_bunny_slippers',
      0.235,
      -0.165,
      0.0,
      Math.PI + 0.06,
      true,
    );

    // Right pair: House Slippers by Dario Demi (CC-BY), toes already facing -Z into bedroom
    loadOpenSourceSlipperPair(
      loader,
      HOUSE_SLIPPERS_GLB_URL,
      'bench_house_slippers',
      0.235,
      0.165,
      0.0,
      -0.06,
      false,
    );
  };

  if (!deferSlippers) {
    loadSlippers(loadingManager);
  }

  return {
    group,
    loadSlippers,
    dispose() {
      disposed = true;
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
