import * as THREE from 'three';
import type { MeshNormalEntry } from '../types/scene';
import { linearHex } from './colorUtils';

export interface BookRigController {
  group: THREE.Group;
  openFromHud: () => void;
  update: (dt: number) => void;
  handlePointerUp: (clientX: number, clientY: number) => boolean;
  hitTest: (clientX: number, clientY: number) => THREE.Intersection | null;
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
  onZoomOpen: () => void;
  onZoomClosed: () => void;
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
    onZoomOpen,
    onZoomClosed,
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

    for (let y = 0; y < ch; y++) {
      const v = y / ch;
      const edgeDist = Math.min(v, 1.0 - v);
      const occ = 0.76 + 0.24 * Math.min(1.0, edgeDist / 0.08);
      for (let x = 0; x < cw; x++) {
        const u = x / cw;
        const wobble =
          Math.sin(u * Math.PI * 10.0 + v * 4.0) * 0.35 +
          Math.sin(u * Math.PI * 23.0) * 0.18;
        const t = (y + wobble * period) / period;
        const idx = Math.floor(t);
        const f = t - idx;
        const gap = Math.exp(-Math.pow(Math.min(f, 1.0 - f) / 0.19, 2));
        let lum =
          sheetLum[((idx % sheetLum.length) + sheetLum.length) % sheetLum.length];
        lum *= (1.0 - gap * 0.38) * occ;
        const p = (y * cw + x) * 4;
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

  function buildHeadbandTexture() {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#a63a50' : '#f3e7d3';
      ctx.fillRect(0, i * 8, 16, 8);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 3);
    disposableTextures.push(tex);
    return tex;
  }

  const texLoader = new THREE.TextureLoader();
  function loadBookTex(key: string): THREE.Texture {
    const t = texLoader.load(`/assets/book/${key}.jpg`);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = Math.min(maxAniso, 8);
    disposableTextures.push(t);
    return t;
  }

  const texCover = loadBookTex('cover');
  const edgeTex = buildProceduralPageEdgeTextures();
  const pageTextures = [
    { front: loadBookTex('p0_front'), back: loadBookTex('p0_back') },
    { front: loadBookTex('p1_front'), back: loadBookTex('p1_back') },
    { front: loadBookTex('p2_front'), back: loadBookTex('p2_back') },
    { front: loadBookTex('p3_front'), back: loadBookTex('p3_back') },
  ];
  const texBaseRight = loadBookTex('base_right');
  const texFlyleafLeft = loadBookTex('flyleaf_left');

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

  const matHeadband = new THREE.MeshStandardMaterial({
    map: buildHeadbandTexture(),
    roughness: 0.75,
    metalness: 0.0,
  });

  const matLeftTop = new THREE.MeshStandardMaterial({
    map: texFlyleafLeft,
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.0,
  });
  matLeftTop.shadowSide = THREE.FrontSide;

  const matRightTop = new THREE.MeshStandardMaterial({
    map: pageTextures[0].front,
    roughness: 0.92,
    metalness: 0.0,
  });
  matRightTop.shadowSide = THREE.FrontSide;

  const matTurnFront = new THREE.MeshStandardMaterial({
    map: pageTextures[0].front,
    roughness: 0.92,
    metalness: 0.0,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const matTurnBack = new THREE.MeshStandardMaterial({
    map: pageTextures[0].back,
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
    matHeadband,
    matLeftTop,
    matRightTop,
    matTurnFront,
    matTurnBack,
  );

  const bookGroup = new THREE.Group();

  function evalCoverFrame(s: number, openAmt: number) {
    const theta = Math.PI * (1.0 - openAmt);
    if (s >= 0.0) {
      return { cx: s, cy: BOARD_T * 0.5, nx: 0.0, ny: 1.0 };
    }
    if (theta < 1e-4) {
      if (s >= -SPINE_ARC) {
        const u = -s / SPINE_ARC;
        const arch = 0.00045 * Math.sin(u * Math.PI);
        return { cx: s, cy: BOARD_T * 0.5 - arch, nx: 0.0, ny: 1.0 };
      }
      return { cx: s, cy: BOARD_T * 0.5, nx: 0.0, ny: 1.0 };
    }
    const R = SPINE_ARC / theta;
    if (s >= -SPINE_ARC) {
      const u = -s / SPINE_ARC;
      const a = u * theta;
      return {
        cx: -R * Math.sin(a),
        cy: BOARD_T * 0.5 + R * (1.0 - Math.cos(a)),
        nx: Math.sin(a),
        ny: Math.cos(a),
      };
    } else {
      const d = -(s + SPINE_ARC);
      const cx1 = -R * Math.sin(theta);
      const cy1 = BOARD_T * 0.5 + R * (1.0 - Math.cos(theta));
      const tx = -Math.cos(theta);
      const ty = Math.sin(theta);
      return {
        cx: cx1 + d * tx,
        cy: cy1 + d * ty,
        nx: Math.sin(theta),
        ny: Math.cos(theta),
      };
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
  disposableGeometries.push(coverGeo);

  const coverMesh = new THREE.Mesh(coverGeo, [matCloth, matCover, matEndpaper]);
  bookGroup.add(coverMesh);

  function updateCoverMesh(openAmt: number) {
    const pos = coverGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < coverMeta.length; i++) {
      const vm = coverMeta[i];
      const fr = evalCoverFrame(vm.s, openAmt);
      pos.setXYZ(i, fr.cx + fr.nx * vm.off, fr.cy + fr.ny * vm.off, vm.z);
    }
    pos.needsUpdate = true;
    coverGeo.computeVertexNormals();
    coverGeo.computeBoundingSphere();
  }

  // Woven striped headbands
  const hbGeo = new THREE.CylinderGeometry(0.0017, 0.0017, 0.0055, 14);
  hbGeo.rotateX(Math.PI * 0.5);
  disposableGeometries.push(hbGeo);
  const hbHead = new THREE.Mesh(hbGeo, matHeadband);
  const hbTail = new THREE.Mesh(hbGeo, matHeadband);
  bookGroup.add(hbHead);
  bookGroup.add(hbTail);

  function updateHeadbands(openAmt: number) {
    const fr = evalCoverFrame(-SPINE_ARC * 0.5, openAmt);
    const off = SPINE_T * 0.5 + 0.0011;
    const hx = fr.cx + fr.nx * off;
    const hy = fr.cy + fr.ny * off;
    hbHead.position.set(hx, hy, -(PAGE_D * 0.5 - 0.0015));
    hbTail.position.set(hx, hy, +(PAGE_D * 0.5 - 0.0015));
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
  interface PageVertMeta {
    iu: number;
    iv: number;
    zSign: number;
  }

  function makePageHalfMesh(signX: number, topMat: THREE.MeshStandardMaterial) {
    const geo = new THREE.BufferGeometry();
    const meta: PageVertMeta[] = [];
    const uvArr: number[] = [];
    const tEdge: Array<[PageVertMeta, [number, number]]> = [];
    const tTop: Array<[PageVertMeta, [number, number]]> = [];

    function pQ(
      arr: Array<[PageVertMeta, [number, number]]>,
      a: PageVertMeta,
      b: PageVertMeta,
      c: PageVertMeta,
      d: PageVertMeta,
      ua: [number, number],
      ub: [number, number],
      uc: [number, number],
      ud: [number, number],
    ) {
      arr.push([a, ua], [b, ub], [c, uc], [a, ua], [c, uc], [d, ud]);
    }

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
        pQ(tTop, a, b, c, d, [topU0, 1], [topU0, 0], [topU1, 0], [topU1, 1]);
      } else {
        pQ(tTop, a, d, c, b, [topU0, 1], [topU1, 1], [topU1, 0], [topU0, 0]);
      }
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
          pQ(tEdge, f00, f10, f11, f01, [u0, v0], [u1, v0], [u1, v1], [u0, v1]);
          pQ(tEdge, b10, b00, b01, b11, [u1, v0], [u0, v0], [u0, v1], [u1, v1]);
        } else {
          pQ(tEdge, f10, f00, f01, f11, [u1, v0], [u0, v0], [u0, v1], [u1, v1]);
          pQ(tEdge, b00, b10, b11, b01, [u0, v0], [u1, v0], [u1, v1], [u0, v1]);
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
        pQ(tEdge, f0, b0, b1, f1, [0, v0], [1, v0], [1, v1], [0, v1]);
      } else {
        pQ(tEdge, b0, f0, f1, b1, [0, v0], [1, v0], [1, v1], [0, v1]);
      }
    }

    geo.addGroup(0, tEdge.length, 0);
    geo.addGroup(tEdge.length, tTop.length, 1);
    const all = tEdge.concat(tTop);
    const posArr = new Float32Array(all.length * 3);
    for (let k = 0; k < all.length; k++) {
      meta.push(all[k][0]);
      uvArr.push(all[k][1][0], all[k][1][1]);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
    disposableGeometries.push(geo);

    const mesh = new THREE.Mesh(geo, [matEdge, topMat]);
    bookGroup.add(mesh);

    function updateHalf(openAmt: number, hStack: number) {
      const gx = -SPINE_ARC * 0.5 * openAmt;
      const frMid = evalCoverFrame(-SPINE_ARC * 0.5, openAmt);
      const ySpineFloor = Math.max(BOARD_T * 0.6, frMid.cy + SPINE_T * 0.45);

      const theta = Math.PI * (1.0 - openAmt);
      const txL = -Math.cos(theta);
      const tyL = Math.sin(theta);
      const nxL = Math.sin(theta);
      const nyL = Math.cos(theta);
      const frHinge = evalCoverFrame(-SPINE_ARC, openAmt);
      const xRootL = frHinge.cx * (1.0 - openAmt) + gx * openAmt;
      const yRootL = frHinge.cy * (1.0 - openAmt) + BOARD_T * 0.5 * openAmt;

      const effWR = W - OVERHANG - gx;
      const effWL = W - OVERHANG + SPINE_ARC * 0.5 * openAmt;

      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < meta.length; i++) {
        const mv = meta[i];
        const u = mv.iu / NU;
        const v = mv.iv / NV;
        const hollow = 0.0011 * Math.sin(v * Math.PI) * (1.0 - openAmt * 0.5);
        const fanPull = 0.001 * openAmt * v;
        const z = mv.zSign * (PAGE_D * 0.5);

        if (signX > 0) {
          const yTop = gullWingY(u, hStack, openAmt);
          const yBot = BOARD_T + (ySpineFloor - BOARD_T) * Math.pow(1.0 - u, 3.0) * openAmt;
          const y = yBot + (yTop - yBot) * v;
          const x = gx + (u * effWR - u * (hollow + fanPull));
          pos.setXYZ(i, x, y, z);
        } else {
          const dAlong = u * effWL - u * (hollow + fanPull);
          const yTopRel =
            (gullWingY(u, hStack, openAmt) - BOARD_T) * openAmt + hStack * (1.0 - openAmt);
          const yBotRel = (ySpineFloor - BOARD_T) * Math.pow(1.0 - u, 3.0) * openAmt;
          const hOff = BOARD_T * 0.5 + (yBotRel + (yTopRel - yBotRel) * v);
          const x = xRootL + dAlong * txL + hOff * nxL;
          const y = yRootL + dAlong * tyL + hOff * nyL;
          pos.setXYZ(i, x, y, z);
        }
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
    }

    return { mesh, updateHalf };
  }

  const rightHalf = makePageHalfMesh(+1, matRightTop);
  const leftHalf = makePageHalfMesh(-1, matLeftTop);

  // 3. 24-segment curved turning sheet
  const TURN_SEGS = 24;
  const turnGeoF = new THREE.PlaneGeometry(PAGE_W, PAGE_D, TURN_SEGS, 1);
  turnGeoF.rotateX(-Math.PI * 0.5);
  turnGeoF.translate(PAGE_W * 0.5, 0, 0);

  const turnGeoB = new THREE.PlaneGeometry(PAGE_W, PAGE_D, TURN_SEGS, 1);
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
  const turnGroup = new THREE.Group();
  turnGroup.add(turnMeshF);
  turnGroup.add(turnMeshB);
  turnGroup.visible = false;
  bookGroup.add(turnGroup);

  function updateTurningSheet(tTurn: number, openAmt: number, hRight: number, hLeft: number) {
    const gx = -SPINE_ARC * 0.5 * openAmt;
    const effWR = W - OVERHANG - gx - 0.001 * openAmt;
    const effWL = W - OVERHANG + SPINE_ARC * 0.5 * openAmt - 0.001 * openAmt;
    const ang = tTurn * Math.PI;
    const midPeak = Math.sin(ang);
    const bArc = smoothstep(0.0, 0.14, tTurn) * smoothstep(1.0, 0.86, tTurn);
    const clearOff = 0.00012 + 0.001 * bArc;
    const yGutter =
      Math.max(gullWingY(0.0, hRight, openAmt), gullWingY(0.0, hLeft, openAmt)) + clearOff;

    function writeSheet(geo: THREE.PlaneGeometry, nOff: number) {
      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const col = i % (TURN_SEGS + 1);
        const row = Math.floor(i / (TURN_SEGS + 1));
        const u = col / TURN_SEGS;
        const z = (row === 0 ? -1 : 1) * (PAGE_D * 0.5) * (geo === turnGeoF ? 1 : -1);

        const rx = gx + u * effWR;
        const ry = gullWingY(u, hRight, openAmt) + clearOff;
        const lx = gx - u * effWL;
        const ly = gullWingY(u, hLeft, openAmt) + clearOff;

        const lag = 0.28 * midPeak * Math.pow(u, 1.25);
        const phi = Math.max(0.0, Math.min(Math.PI, ang - lag));
        const r = u * (effWR * (1.0 - tTurn) + effWL * tTurn);
        const arcX = gx + Math.cos(phi) * r;
        const arcY =
          yGutter + Math.sin(phi) * r * 0.92 + Math.sin(u * Math.PI) * 0.009 * midPeak;

        let x: number;
        let y: number;
        if (tTurn < 0.5) {
          x = rx * (1.0 - bArc) + arcX * bArc;
          y = ry * (1.0 - bArc) + arcY * bArc;
        } else {
          x = lx * (1.0 - bArc) + arcX * bArc;
          y = ly * (1.0 - bArc) + arcY * bArc;
        }

        if (x >= gx) {
          const uR = Math.max(0.0, Math.min(1.0, (x - gx) / Math.max(effWR, 1e-4)));
          y = Math.max(y, gullWingY(uR, hRight, openAmt) + clearOff);
        } else {
          const uL = Math.max(0.0, Math.min(1.0, (gx - x) / Math.max(effWL, 1e-4)));
          y = Math.max(y, gullWingY(uL, hLeft, openAmt) + clearOff);
        }

        const nxS = -Math.sin(phi);
        const nyS = Math.cos(phi);
        pos.setXYZ(i, x + nxS * nOff, y + nyS * nOff, z);
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
    }

    const sep = 0.00005 + 0.0002 * bArc;
    writeSheet(turnGeoF, +sep);
    writeSheet(turnGeoB, -sep);
  }

  const clickableMeshes: THREE.Mesh[] = [];
  bookGroup.traverse((m) => {
    if ((m as THREE.Mesh).isMesh) {
      const mesh = m as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      clickableMeshes.push(mesh);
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
    const turned = Math.max(0, Math.min(4, spreadIdx - 1));
    if (turned === 0) {
      matLeftTop.map = texFlyleafLeft;
      matLeftTop.color.setHex(0xffffff);
    } else {
      matLeftTop.map = pageTextures[turned - 1].back;
      matLeftTop.color.setHex(0xffffff);
    }
    matLeftTop.needsUpdate = true;

    if (turned >= 4) {
      matRightTop.map = texBaseRight;
    } else {
      matRightTop.map = pageTextures[turned].front;
    }
    matRightTop.needsUpdate = true;
  }

  let stage = 0; // 0=closed, 1=open(p1), 2=p2-3, 3=p4-5, 4=p6-7, 5=p8-fin
  let openProgress = 0;
  let turnActive = false;
  let turnDir = 1;
  let turnProgress = 0;
  let turnPageIdx = 0;

  // Initialize closed state immediately
  updateCoverMesh(0.0);
  updateHeadbands(0.0);
  rightHalf.updateHalf(0.0, INNER_H);
  leftHalf.mesh.visible = false;

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const localPt = new THREE.Vector3();

  function hitTest(clientX: number, clientY: number): THREE.Intersection | null {
    const w = domElement.clientWidth || window.innerWidth || 1;
    const h = domElement.clientHeight || window.innerHeight || 1;
    pointer.x = (clientX / w) * 2 - 1;
    pointer.y = -(clientY / h) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(clickableMeshes, false);
    return hits.length > 0 ? hits[0] : null;
  }

  function handlePointerUp(clientX: number, clientY: number): boolean {
    const hit = hitTest(clientX, clientY);
    if (!hit || turnActive) return false;

    if (stage === 0) {
      stage = 1;
      applySpreadTextures(1);
      onZoomOpen();
      return true;
    }

    localPt.copy(hit.point);
    bookGroup.worldToLocal(localPt);
    const gxMid = -SPINE_ARC * 0.5;
    if (localPt.x < gxMid) {
      if (stage === 1) {
        stage = 0;
        onZoomClosed();
      } else {
        const pIdx = stage - 2;
        stage -= 1;
        turnActive = true;
        turnDir = -1;
        turnProgress = 1.0;
        turnPageIdx = pIdx;
        matTurnFront.map = pageTextures[pIdx].front;
        matTurnBack.map = pageTextures[pIdx].back;
        matTurnFront.needsUpdate = true;
        matTurnBack.needsUpdate = true;

        matLeftTop.map = pIdx === 0 ? texFlyleafLeft : pageTextures[pIdx - 1].back;
        matLeftTop.color.setHex(0xffffff);
        matLeftTop.needsUpdate = true;

        const oa = easeInOutCubic(openProgress);
        const ls = 0.34 + 0.32 * ((pIdx + 1) / 4.0);
        updateTurningSheet(1.0, oa, INNER_H * (1.0 - ls), INNER_H * ls);
        turnGroup.visible = true;
      }
    } else {
      if (stage >= 5) {
        stage = 0;
        onZoomClosed();
      } else {
        const pIdx = stage - 1;
        stage += 1;
        turnActive = true;
        turnDir = 1;
        turnProgress = 0.0;
        turnPageIdx = pIdx;
        matTurnFront.map = pageTextures[pIdx].front;
        matTurnBack.map = pageTextures[pIdx].back;
        matTurnFront.needsUpdate = true;
        matTurnBack.needsUpdate = true;
        applySpreadTextures(stage);

        matLeftTop.map = pIdx === 0 ? texFlyleafLeft : pageTextures[pIdx - 1].back;
        matLeftTop.color.setHex(0xffffff);
        matLeftTop.needsUpdate = true;

        const oa = easeInOutCubic(openProgress);
        const ls = 0.34 + 0.32 * (pIdx / 4.0);
        updateTurningSheet(0.0, oa, INNER_H * (1.0 - ls), INNER_H * ls);
        turnGroup.visible = true;
      }
    }
    return true;
  }

  return {
    group: bookGroup,
    openFromHud() {
      if (stage === 0) {
        stage = 1;
        applySpreadTextures(1);
      }
    },
    hitTest,
    handlePointerUp,
    update(dt: number) {
      const coverTarget = stage >= 1 ? 1.0 : 0.0;
      let needUpdateBlocks = false;

      if (Math.abs(openProgress - coverTarget) > 0.0005) {
        openProgress +=
          Math.sign(coverTarget - openProgress) *
          Math.min(Math.abs(coverTarget - openProgress), dt * 1.55);
        needUpdateBlocks = true;
      }

      const openAmt = easeInOutCubic(openProgress);
      const hTotal = INNER_H;

      let liveTurned = Math.max(0, Math.min(4, stage - 1));
      let te = 0.0;
      let turnJustEnded = false;

      if (turnActive) {
        turnProgress += turnDir * dt * 1.85;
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

      const turnedFrac = Math.max(0.0, Math.min(1.0, liveTurned / 4.0));
      const leftShare = 0.34 + 0.32 * turnedFrac;
      const hRight = openAmt < 0.04 ? hTotal : hTotal * (1.0 - leftShare);
      const hLeft = openAmt < 0.04 ? 0.0004 : hTotal * leftShare;

      if (needUpdateBlocks) {
        updateCoverMesh(openAmt);
        updateHeadbands(openAmt);
      }
      if (needUpdateBlocks || turnActive || turnJustEnded) {
        rightHalf.updateHalf(openAmt, hRight);
        leftHalf.mesh.visible = openAmt >= 0.04;
        if (leftHalf.mesh.visible) {
          leftHalf.updateHalf(openAmt, hLeft);
        }
      }
      if (turnActive) {
        updateTurningSheet(te, openAmt, hRight, hLeft);
      }
    },
    dispose() {
      disposableGeometries.forEach((g) => g.dispose());
      disposableMaterials.forEach((m) => m.dispose());
      disposableTextures.forEach((t) => t.dispose());
      scene.remove(bookGroup);
    },
  };
}
