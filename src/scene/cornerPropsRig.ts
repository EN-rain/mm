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

export function createWoodGrainTexture(
  baseHex: string,
  grainHex: string,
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

/**
 * Adds bespoke corner furnishings in the open zones:
 * 1. Space below the air conditioner (+X wall, between piano and bedroom door):
 *    - Low Birch Vinyl/Record Cabinet filled with colorful LP sleeves, book stack, and mini succulent.
 * 2. Area beneath the wall mirror (+Z wall, between trash can and door corner):
 *    - Entryway Bench with plush tufted cushion and slatted lower rack stocked with
 *      free CC-BY open-source 3D slippers (Bunny Slippers + House Slippers).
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

  for (const container of [cabinetGroup, benchGroup]) {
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

  // Remove now-empty helper pivots under cabinetGroup
  cabinetGroup.clear();
  group.remove(cabinetGroup);

  for (const bucket of propsBuckets.values()) {
    const mergedGeo = mergeGeometries(bucket.geos, false);
    for (let i = 0; i < bucket.geos.length; i++) {
      bucket.geos[i].dispose();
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
