import * as THREE from 'three';
import type { MeshNormalEntry } from '../types/scene';
import { linearHex } from './colorUtils';
import { createWoodGrainTexture } from './cornerPropsRig';
import { createGltfLoader } from './gltfLoaderFactory';

export interface KotatsuBounds {
  centerX: number;
  topY: number;
  centerZ: number;
  widthX: number;
  depthZ: number;
  floorY: number;
}

export interface KotatsuRigController {
  group: THREE.Group;
  steamMesh: THREE.Mesh;
  loadTeacup: (loadingManager?: THREE.LoadingManager) => void;
  update: (nowSec: number) => void;
  dispose: () => void;
}

interface KotatsuRigOptions {
  scene: THREE.Scene;
  bounds: KotatsuBounds;
  maxAniso: number;
  normalMatFront: THREE.MeshNormalMaterial;
  normalMatDouble: THREE.MeshNormalMaterial;
  meshEntries: MeshNormalEntry[];
  onAssetLoaded?: () => void;
  onTeacupLoaded?: (root: THREE.Object3D) => void;
  loadingManager?: THREE.LoadingManager;
  deferTeacup?: boolean;
}

const KOTATSU_GLB_URL = '/assets/models/kotatsu.glb';
const TEACUP_GLB_URL = '/assets/models/teacup.glb';

/**
 * Generates a soft feathered translucent steam wisp texture for the teacup.
 */
function createSteamWispTexture(): THREE.CanvasTexture {
  const w = 64;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, w, h);
  const spots: Array<[number, number, number, number]> = [
    [32, 98, 16, 0.34],
    [28, 76, 18, 0.5],
    [36, 54, 17, 0.46],
    [30, 34, 15, 0.32],
    [34, 18, 11, 0.16],
  ];
  for (const [cx, cy, r, a] of spots) {
    const rad = ctx.createRadialGradient(cx, cy, 1, cx, cy, r);
    rad.addColorStop(0, `rgba(255, 250, 248, ${a})`);
    rad.addColorStop(0.55, `rgba(255, 244, 242, ${a * 0.45})`);
    rad.addColorStop(1, 'rgba(255, 244, 242, 0)');
    ctx.fillStyle = rad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMergedSteamGeometry(cupHeightTarget: number): THREE.BufferGeometry {
  const count = 3;
  const hw = 0.036 * 0.5;
  const hh = 0.072 * 0.5;
  const positions = new Float32Array(count * 4 * 3);
  const uvs = new Float32Array(count * 4 * 2);
  const basePositions = new Float32Array(count * 4 * 3);
  const wispParams = new Float32Array(count * 4 * 4);
  const indices: number[] = [];

  const cornerXY: ReadonlyArray<[number, number, number, number]> = [
    [-hw, -hh, 0, 0],
    [hw, -hh, 1, 0],
    [hw, hh, 1, 1],
    [-hw, hh, 0, 1],
  ];

  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const baseX = Math.cos(angle) * 0.007;
    const baseY = cupHeightTarget + 0.028;
    const baseZ = Math.sin(angle) * 0.007;
    const phase = i * 0.333;
    const speed = 0.26 + i * 0.03;
    const rotY = i * 1.05;

    const vBase = i * 4;
    for (let c = 0; c < 4; c++) {
      const vi = vBase + c;
      const [lx, ly, u, v] = cornerXY[c];
      positions[vi * 3] = lx;
      positions[vi * 3 + 1] = ly;
      positions[vi * 3 + 2] = 0;

      uvs[vi * 2] = u;
      uvs[vi * 2 + 1] = v;

      basePositions[vi * 3] = baseX;
      basePositions[vi * 3 + 1] = baseY;
      basePositions[vi * 3 + 2] = baseZ;

      wispParams[vi * 4] = phase;
      wispParams[vi * 4 + 1] = speed;
      wispParams[vi * 4 + 2] = rotY;
      wispParams[vi * 4 + 3] = i;
    }

    indices.push(vBase, vBase + 1, vBase + 2, vBase, vBase + 2, vBase + 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aBasePos', new THREE.BufferAttribute(basePositions, 3));
  geo.setAttribute('aWispParams', new THREE.BufferAttribute(wispParams, 4));
  geo.setIndex(indices);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, cupHeightTarget + 0.062, 0), 0.14);
  return geo;
}

function cloneRemappedCanvasTexture(
  canvas: HTMLCanvasElement,
  srcTex: THREE.Texture | null,
  maxAniso: number,
  wrapFallback: THREE.Wrapping = THREE.ClampToEdgeWrapping,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = srcTex ? srcTex.wrapS : wrapFallback;
  tex.wrapT = srcTex ? srcTex.wrapT : wrapFallback;
  tex.flipY = srcTex ? srcTex.flipY : false;
  tex.anisotropy = Math.min(maxAniso, 8);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Remaps the square kotatsu floor mat (Alfombra) to match the exact pastel periwinkle-lavender
 * palette & crisp border stripe of the room's floor rugs (mat_72 / mat_75 / mat_148).
 */
function buildSquareMat75Texture(
  srcTex: THREE.Texture | null,
  maxAniso: number,
): THREE.CanvasTexture {
  const srcImg = srcTex?.image as
    | (HTMLImageElement | HTMLCanvasElement | ImageBitmap)
    | undefined;
  const w = srcImg && 'width' in srcImg && srcImg.width > 0 ? srcImg.width : 512;
  const h = srcImg && 'height' in srcImg && srcImg.height > 0 ? srcImg.height : 512;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  if (srcImg && 'width' in srcImg && srcImg.width > 0) {
    ctx.drawImage(srcImg as CanvasImageSource, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;

    // Precomputed 256-entry LUT avoids per-pixel float math during room load
    const lutR = new Uint8Array(256);
    const lutG = new Uint8Array(256);
    const lutB = new Uint8Array(256);
    for (let l = 0; l < 256; l++) {
      const t = Math.max(0, Math.min(1, (l - 144) / 34));
      lutR[l] = Math.round(186 + t * 22);
      lutG[l] = Math.round(189 + t * 22);
      lutB[l] = Math.round(215 + t * 15);
    }

    // Remap Alfombra's woven luminance range (144..178) onto the bedroom's pastel periwinkle-lavender
    // curve centered at #c5c8de (197, 200, 222)
    for (let i = 0; i < d.length; i += 4) {
      const lum = (77 * d[i] + 150 * d[i + 1] + 29 * d[i + 2]) >> 8;
      d[i] = lutR[lum];
      d[i + 1] = lutG[lum];
      d[i + 2] = lutB[lum];
    }
    ctx.putImageData(imgData, 0, 0);
  } else {
    ctx.fillStyle = '#c5c8de';
    ctx.fillRect(0, 0, w, h);
  }

  // Subtle crisp white-lavender border stripe matching the room mats
  const inset = Math.round(Math.min(w, h) * 0.042);
  const strokeW = Math.max(4, Math.round(Math.min(w, h) * 0.016));
  ctx.strokeStyle = 'rgba(246, 247, 255, 0.88)';
  ctx.lineWidth = strokeW;
  ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);

  return cloneRemappedCanvasTexture(canvas, srcTex, maxAniso);
}

/**
 * Remaps the dark red GLB futon blanket (Manto, raw lum ~24..82) onto a cohesive
 * pastel twilight-lilac / dusty lavender quilt palette harmonizing with the room's
 * curtains, lavender walls (#ede5fa), and sofa/rugs (#ced2e4 / #c5c8de).
 */
function buildKotatsuBlanketTexture(
  srcTex: THREE.Texture | null,
  maxAniso: number,
): THREE.CanvasTexture {
  const srcImg = srcTex?.image as
    | (HTMLImageElement | HTMLCanvasElement | ImageBitmap)
    | undefined;
  const w = srcImg && 'width' in srcImg && srcImg.width > 0 ? srcImg.width : 512;
  const h = srcImg && 'height' in srcImg && srcImg.height > 0 ? srcImg.height : 512;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  if (srcImg && 'width' in srcImg && srcImg.width > 0) {
    ctx.drawImage(srcImg as CanvasImageSource, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;

    // Precomputed 256-entry LUT eliminates millions of Math.pow() calls on the main CPU thread
    const lutR = new Uint8Array(256);
    const lutG = new Uint8Array(256);
    const lutB = new Uint8Array(256);
    for (let l = 0; l < 256; l++) {
      const rawT = Math.max(0, Math.min(1, (l - 32) / 42));
      const t = Math.pow(rawT, 0.9);
      lutR[l] = Math.round(132 + t * 68);
      lutG[l] = Math.round(124 + t * 68);
      lutB[l] = Math.round(178 + t * 56);
    }

    // Stretch Manto's narrow fold-shading range (32..74) smoothly into soft dusty lilac-lavender
    // shadows (#8078ae) -> mid (#a098cd) -> sunlit pastel folds (#c5bfe8)
    for (let i = 0; i < d.length; i += 4) {
      const lum = (77 * d[i] + 150 * d[i + 1] + 29 * d[i + 2]) >> 8;
      d[i] = lutR[lum];
      d[i + 1] = lutG[lum];
      d[i + 2] = lutB[lum];
    }
    ctx.putImageData(imgData, 0, 0);
  } else {
    ctx.fillStyle = '#a098cd';
    ctx.fillRect(0, 0, w, h);
  }

  // Delicate woven cross-hatch & soft lavender-cream quilt accent lines so fabric reads plush & cozy
  ctx.strokeStyle = 'rgba(244, 240, 255, 0.12)';
  ctx.lineWidth = Math.max(1, Math.round(Math.min(w, h) * 0.0028));
  const step = Math.max(24, Math.round(Math.min(w, h) / 14));
  ctx.beginPath();
  for (let x = step * 0.5; x < w; x += step) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
  }
  for (let y = step * 0.5; y < h; y += step) {
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
  }
  ctx.stroke();

  return cloneRemappedCanvasTexture(canvas, srcTex, maxAniso, THREE.RepeatWrapping);
}

/**
 * Builds the exact light birch wood grain texture used on the bedroom vinyl cabinet
 * (#edd1b6 base with #c69a74 grain lines) so the kotatsu tabletop matches it seamlessly.
 */
function buildKotatsuBirchTexture(maxAniso: number): THREE.CanvasTexture {
  const tex = createWoodGrainTexture('#edd1b6', '#c69a74', maxAniso);
  tex.repeat.set(1.15, 1.15);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Loads free CC-Attribution 3D assets for the Cozy Kotatsu Table Centerpiece:
 * - /assets/models/kotatsu.glb (Kotatsu by Arya, CC Attribution) — real cloth-simulated blanket,
 *   wooden tabletop, and fitted square floor mat (Alfombra) with zero blanket-to-mat clipping
 * - /assets/models/teacup.glb (Japanese Tea Cup by Melina.Thadea, CC Attribution) — ceramic yunomi teacup
 * - Animated rising steam wisps floating above the teacup
 */
export function createCozyKotatsuRig(opts: KotatsuRigOptions): KotatsuRigController {
  const {
    scene,
    bounds,
    maxAniso,
    normalMatFront,
    normalMatDouble,
    meshEntries,
    onAssetLoaded,
    onTeacupLoaded,
    loadingManager,
    deferTeacup = false,
  } = opts;
  const { centerX, topY, centerZ, widthX, depthZ, floorY } = bounds;

  const group = new THREE.Group();
  group.name = 'CozyKotatsuGroup';
  group.position.set(centerX, floorY, centerZ);
  scene.add(group);

  let disposed = false;
  const disposables: Array<{ dispose: () => void }> = [];
  const addedEntries: MeshNormalEntry[] = [];

  const registerSolidMesh = (mesh: THREE.Mesh, doubleSided = false) => {
    const isArr = Array.isArray(mesh.material);
    const litMats = isArr ? (mesh.material as THREE.Material[]) : [mesh.material as THREE.Material];
    const normalMat = doubleSided ? normalMatDouble : normalMatFront;
    const normalMats = litMats.map(() => normalMat);
    const entry: MeshNormalEntry = { mesh, isArray: isArr, litMats, normalMats };
    meshEntries.push(entry);
    addedEntries.push(entry);
  };

  const tableHeight = Math.max(0.28, topY - floorY);
  // Keep authentic square kotatsu proportions (0.60m × 0.60m tabletop) with its fitted square floor mat (~1.32m × 1.32m)
  const sideSize = Math.max(0.56, Math.min(0.60, Math.min(widthX || 0.6, depthZ || 0.6)));
  const topW = sideSize;
  const topD = sideSize;
  const halfW = topW * 0.5;
  const halfD = topD * 0.5;

  const loader = createGltfLoader(loadingManager);

  // 1. Load real cloth-simulated Japanese Kotatsu + fitted square floor mat GLB asset
  loader.load(
    KOTATSU_GLB_URL,
    (gltf) => {
      if (disposed) return;
      const root = gltf.scene;
      root.name = 'kotatsu_glb_root';

      // Keep the kotatsu's fitted square floor mat (Alfombra) visible and hide only the tabletop placemats
      // (Esterilla / Bordes) so the About sketchbook and teacup rest cleanly on the wood top.
      const hiddenKeywords = ['esterilla', 'bordes'];
      const found: {
        tabla: THREE.Mesh | null;
        manto: THREE.Mesh | null;
        alfombra: THREE.Mesh | null;
      } = {
        tabla: null,
        manto: null,
        alfombra: null,
      };

      root.traverse((obj) => {
        const lower = obj.name.toLowerCase();
        const m = obj as THREE.Mesh;
        if (hiddenKeywords.some((k) => lower.includes(k))) {
          obj.visible = false;
          if (m.isMesh) {
            m.geometry?.dispose();
            const hMats = Array.isArray(m.material) ? m.material : [m.material];
            hMats.forEach((hm) => {
              const sm = hm as THREE.MeshStandardMaterial;
              sm.map?.dispose();
              sm.normalMap?.dispose();
              sm.roughnessMap?.dispose();
              sm.metalnessMap?.dispose();
              sm.aoMap?.dispose();
              sm.emissiveMap?.dispose();
              hm?.dispose();
            });
          }
          return;
        }
        if (!m.isMesh) return;

        if (lower.includes('tabla')) found.tabla = m;
        if (lower.includes('manto')) found.manto = m;
        if (lower.includes('alfombra')) found.alfombra = m;

        // Convert PBR material cleanly to bedroom's anime MeshLambertMaterial while keeping real textures
        const srcMats = Array.isArray(m.material) ? m.material : [m.material];
        const nextMats = srcMats.map((raw) => {
          const std = raw as THREE.MeshStandardMaterial;
          std.normalMap?.dispose();
          std.roughnessMap?.dispose();
          std.metalnessMap?.dispose();
          std.aoMap?.dispose();
          std.emissiveMap?.dispose();
          const srcMap = std.map ?? null;
          let finalMap: THREE.Texture | null = srcMap;

          if (lower.includes('alfombra')) {
            finalMap = buildSquareMat75Texture(srcMap, maxAniso);
            if (srcMap) srcMap.dispose();
            disposables.push(finalMap);
          } else if (lower.includes('manto')) {
            finalMap = buildKotatsuBlanketTexture(srcMap, maxAniso);
            if (srcMap) srcMap.dispose();
            disposables.push(finalMap);
          } else if (lower.includes('tabla') || lower.includes('mesa')) {
            finalMap = buildKotatsuBirchTexture(maxAniso);
            if (srcMap) srcMap.dispose();
            disposables.push(finalMap);
          } else if (finalMap) {
            finalMap.colorSpace = THREE.SRGBColorSpace;
            finalMap.anisotropy = Math.min(maxAniso, 8);
            disposables.push(finalMap);
          }

          // Calibrated soft emissive lift matching room lighting & cornerPropsRig birch wood
          const tint = 0xffffff;
          let emissive = 0x000000;
          let emissiveIntensity = 0;
          if (lower.includes('alfombra')) {
            emissive = 0x2c2a3f;
            emissiveIntensity = 0.14;
          } else if (lower.includes('manto')) {
            emissive = 0x3b345c;
            emissiveIntensity = 0.24;
          } else if (lower.includes('tabla') || lower.includes('mesa')) {
            emissive = 0x4a3121;
            emissiveIntensity = 0.16;
          }

          const lambert = new THREE.MeshLambertMaterial({
            map: finalMap,
            color: linearHex(tint),
            emissive: linearHex(emissive),
            emissiveIntensity,
            side:
              lower.includes('manto') || lower.includes('alfombra')
                ? THREE.DoubleSide
                : THREE.FrontSide,
          });
          raw.dispose();
          disposables.push(lambert);
          return lambert;
        });

        m.material = Array.isArray(m.material) ? nextMats : nextMats[0];
        m.castShadow = !lower.includes('alfombra');
        m.receiveShadow = true;
        disposables.push(m.geometry);
      });

      if (found.alfombra) {
        // Multiply (never overwrite!) Alfombra_Alfombra_0's native 66.17 FBX scale so the
        // square kotatsu mattress/floor mat spans ~1.67m × 1.66m horizontally and has a plush
        // ~1.2cm padded shikibuton profile strictly beneath Manto (bottom y=0.4844) with zero clipping.
        found.alfombra.scale.x *= 1.26;
        found.alfombra.scale.y *= 1.26;
        found.alfombra.scale.z *= 1.78;
        found.alfombra.position.z = 0.465;
      }

      root.updateMatrixWorld(true);

      // Compute exact world-space bounding boxes of Tabla (wood top), Manto (blanket), and Alfombra (square floor mat)
      const tablaBox = new THREE.Box3();
      const mantoBox = new THREE.Box3();
      const alfombraBox = new THREE.Box3();
      if (found.tabla) {
        tablaBox.setFromObject(found.tabla);
      } else {
        tablaBox.setFromObject(root);
      }
      if (found.manto) {
        mantoBox.setFromObject(found.manto);
      } else {
        mantoBox.copy(tablaBox);
      }
      if (found.alfombra) {
        alfombraBox.setFromObject(found.alfombra);
      } else {
        alfombraBox.copy(mantoBox);
      }

      const tablaSize = new THREE.Vector3();
      const tablaCenter = new THREE.Vector3();
      tablaBox.getSize(tablaSize);
      tablaBox.getCenter(tablaCenter);

      const rawTopY = tablaBox.max.y;
      const rawBottomY = Math.min(alfombraBox.min.y, mantoBox.min.y, tablaBox.min.y);
      const rawH = Math.max(0.001, rawTopY - rawBottomY);
      const rawW = Math.max(0.001, tablaSize.x);
      const rawD = Math.max(0.001, tablaSize.z);

      // Seat the square floor mat cleanly (+2mm) atop the wooden floorboards while Tabla top stays FLUSH at tableHeight
      const floorLift = 0.002;
      const sx = topW / rawW;
      const sz = topD / rawD;
      const sy = (tableHeight - floorLift) / rawH;

      root.scale.set(sx, sy, sz);
      root.position.set(
        -tablaCenter.x * sx,
        tableHeight - rawTopY * sy,
        -tablaCenter.z * sz,
      );

      group.add(root);
      root.updateMatrixWorld(true);

      root.traverse((obj) => {
        obj.matrixAutoUpdate = false;
        const m = obj as THREE.Mesh;
        if (m.isMesh && m.visible) {
          const lower = m.name.toLowerCase();
          const isDouble = lower.includes('manto') || lower.includes('alfombra');
          registerSolidMesh(m, isDouble);
        }
      });

      onAssetLoaded?.();
    },
    undefined,
    (err) => {
      console.error('Failed to load kotatsu.glb:', err);
    },
  );

  // Subtle warm under-kotatsu cozy heater glow
  const heaterGlow = new THREE.PointLight(linearHex(0xffc996), 0.14 * Math.PI, 0.9, 1.4);
  heaterGlow.position.set(0, 0.12, 0);
  group.add(heaterGlow);

  // 2. Load real Japanese ceramic Teacup GLB asset at front-right corner (clear of open book)
  const cupX = Math.min(halfW - 0.072, Math.max(0.19, halfW * 0.7));
  const cupZ = Math.min(halfD - 0.072, Math.max(0.135, halfD * 0.48));
  const cupHeightTarget = 0.068;

  const cupAnchor = new THREE.Group();
  cupAnchor.name = 'kotatsu_teacup_anchor';
  cupAnchor.position.set(cupX, tableHeight, cupZ);
  group.add(cupAnchor);

  let teacupLoadStarted = false;
  let teacupReady = false;

  const loadTeacup = (cupManager?: THREE.LoadingManager) => {
    if (teacupLoadStarted || disposed) return;
    teacupLoadStarted = true;
    const cupLoader = createGltfLoader(cupManager);
    cupLoader.load(
      TEACUP_GLB_URL,
      (gltf) => {
        if (disposed) return;
        const cupRoot = gltf.scene;
        cupRoot.name = 'kotatsu_teacup_glb';

        cupRoot.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (!m.isMesh) return;
          const srcMats = Array.isArray(m.material) ? m.material : [m.material];
          const nextMats = srcMats.map((raw) => {
            const std = raw as THREE.MeshStandardMaterial;
            const map = std.map ?? null;
            if (map) {
              map.colorSpace = THREE.SRGBColorSpace;
              map.anisotropy = Math.min(maxAniso, 4);
              disposables.push(map);
            }
            const lambert = new THREE.MeshLambertMaterial({
              map,
              color: linearHex(0xffffff),
              side: THREE.DoubleSide,
            });
            raw.dispose();
            disposables.push(lambert);
            return lambert;
          });
          m.material = Array.isArray(m.material) ? nextMats : nextMats[0];
          m.castShadow = true;
          m.receiveShadow = true;
          disposables.push(m.geometry);
        });

        cupRoot.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(cupRoot);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);

        const scale = cupHeightTarget / Math.max(0.001, size.y);
        cupRoot.scale.setScalar(scale);
        cupRoot.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
        cupAnchor.add(cupRoot);
        cupRoot.updateMatrixWorld(true);

        cupRoot.traverse((obj) => {
          obj.matrixAutoUpdate = false;
          const m = obj as THREE.Mesh;
          if (m.isMesh && m.visible) {
            registerSolidMesh(m, true);
          }
        });

        teacupReady = true;
        steamMesh.visible = true;
        onTeacupLoaded?.(cupRoot);
        onAssetLoaded?.();
      },
      undefined,
      (err) => {
        console.error('Failed to load teacup.glb:', err);
      },
    );
  };

  // GPU-animated translucent rising steam wisps (1 draw call in Pass 1, 0 in Pass 2, zero per-frame CPU matrix updates)
  const steamTex = createSteamWispTexture();
  const steamGeo = createMergedSteamGeometry(cupHeightTarget);
  const steamMat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: steamTex },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aBasePos;
      attribute vec4 aWispParams;
      uniform float uTime;
      varying vec2 vUv;
      varying float vOpacity;

      void main() {
        vUv = uv;
        float phase = aWispParams.x;
        float speed = aWispParams.y;
        float rotY = aWispParams.z;
        float idx = aWispParams.w;

        float cycle = fract(uTime * speed + phase);
        float fade = sin(cycle * 3.14159265);
        vOpacity = fade * 0.44;

        float sc = 0.72 + cycle * 0.62;
        float sy = 0.85 + cycle * 0.35;
        vec2 scaled = vec2(position.x * sc, position.y * sy);

        float ry = rotY + sin(uTime * 0.6 + idx) * 0.25;
        float cy = cos(ry);
        float sry = sin(ry);

        vec3 drifted = aBasePos + vec3(
          sin(uTime * 1.45 + phase * 6.28) * 0.007,
          cycle * 0.068,
          cos(uTime * 1.15 + phase * 6.28) * 0.005
        );
        vec3 localPos = drifted + vec3(scaled.x * cy, scaled.y, -scaled.x * sry);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(localPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying vec2 vUv;
      varying float vOpacity;

      void main() {
        vec4 texel = texture2D(uMap, vUv);
        gl_FragColor = vec4(texel.rgb, texel.a * vOpacity);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const steamMesh = new THREE.Mesh(steamGeo, steamMat);
  steamMesh.name = 'kotatsu_teacup_steam';
  steamMesh.visible = false;
  steamMesh.matrixAutoUpdate = false;
  cupAnchor.add(steamMesh);
  disposables.push(steamTex, steamGeo, steamMat);

  group.updateMatrixWorld(true);
  group.matrixAutoUpdate = false;
  heaterGlow.matrixAutoUpdate = false;
  cupAnchor.matrixAutoUpdate = false;

  if (!deferTeacup) {
    loadTeacup(loadingManager);
  }

  return {
    group,
    steamMesh,
    loadTeacup,
    update(nowSec: number) {
      if (!teacupReady) return;
      steamMat.uniforms.uTime.value = nowSec;
    },
    dispose() {
      disposed = true;
      for (let i = 0; i < addedEntries.length; i++) {
        const idx = meshEntries.indexOf(addedEntries[i]);
        if (idx >= 0) meshEntries.splice(idx, 1);
      }
      scene.remove(group);
      for (let i = 0; i < disposables.length; i++) {
        disposables[i].dispose();
      }
    },
  };
}
