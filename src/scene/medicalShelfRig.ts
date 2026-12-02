import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { MeshNormalEntry } from '../types/scene';
import { linearHex } from './colorUtils';
import { createGltfLoader } from './gltfLoaderFactory';

export interface MedicalShelfRigController {
  group: THREE.Group;
  transparentMeshes: THREE.Mesh[];
  waitReady: () => Promise<void>;
  dispose: () => void;
}

interface MedicalShelfRigOptions {
  roomRoot: THREE.Object3D;
  maxAniso: number;
  normalMatFront: THREE.MeshNormalMaterial;
  normalMatDouble: THREE.MeshNormalMaterial;
  meshEntries: MeshNormalEntry[];
  onAssetLoaded?: () => void;
  loadingManager?: THREE.LoadingManager;
}

interface ShelfPropPlacement {
  url: string;
  name: string;
  /** Target position in roomRoot-local coordinates (Y = exact shelf floor height). */
  pos: [number, number, number];
  /** Yaw rotation around Y axis (radians). */
  rotY: number;
  /** Uniform scale fit mode: specify either targetWidthX or targetHeightY in meters. */
  fitAxis: 'x' | 'y';
  targetSize: number;
}

const TOP_SHELF_Y = 1.3945;
const BOTTOM_SHELF_Y = 1.0981;

/**
 * Curated CC0 medical, first-aid, and medicine props arranged inside the 2x2 hanging wall
 * cubby shelf (mesh_260) above the 4-drawer cabinet:
 * - Top-Left cubby: Hard white first-aid medkit case with red cross & handle
 * - Top-Right cubby: Medicine bottle trio (pill bottle, antiseptic syrup bottle, corked red tonic)
 * - Bottom-Left cubby: Soft red emergency first-aid kit pouch with white cross
 * - Bottom-Right cubby: Pastel care/medicine carton box + rolled gauze bandages
 */
const SHELF_PROPS: ShelfPropPlacement[] = [
  // Top-Left Cubby (X ∈ [0.351, 0.641], Y_floor = 1.3945)
  {
    url: '/assets/models/first_aid_kit_hard.glb',
    name: 'shelf_medkit_hard_case',
    pos: [0.496, TOP_SHELF_Y, -2.275],
    rotY: 0.08,
    fitAxis: 'x',
    targetSize: 0.215,
  },

  // Top-Right Cubby (X ∈ [0.656, 0.946], Y_floor = 1.3945)
  {
    url: '/assets/models/pill_bottle.glb',
    name: 'shelf_medicine_pill_bottle',
    pos: [0.724, TOP_SHELF_Y, -2.268],
    rotY: 0.24,
    fitAxis: 'y',
    targetSize: 0.132,
  },
  {
    url: '/assets/models/medicine_bottle.glb',
    name: 'shelf_medicine_syrup_bottle',
    pos: [0.802, TOP_SHELF_Y, -2.295],
    rotY: -0.18,
    fitAxis: 'y',
    targetSize: 0.164,
  },
  {
    url: '/assets/models/tonic_bottle.glb',
    name: 'shelf_medicine_tonic_bottle',
    pos: [0.878, TOP_SHELF_Y, -2.262],
    rotY: 0.36,
    fitAxis: 'y',
    targetSize: 0.106,
  },

  // Bottom-Left Cubby (X ∈ [0.351, 0.641], Y_floor = 1.0981)
  {
    url: '/assets/models/first_aid_kit.glb',
    name: 'shelf_medkit_soft_pouch',
    pos: [0.496, BOTTOM_SHELF_Y, -2.280],
    rotY: -0.07,
    fitAxis: 'x',
    targetSize: 0.205,
  },

  // Bottom-Right Cubby (X ∈ [0.656, 0.946], Y_floor = 1.0981)
  {
    url: '/assets/models/medicine_box.glb',
    name: 'shelf_medicine_care_box',
    pos: [0.864, BOTTOM_SHELF_Y, -2.298],
    rotY: -0.22,
    fitAxis: 'y',
    targetSize: 0.152,
  },
  {
    url: '/assets/models/bandages.glb',
    name: 'shelf_bandages_roll_large',
    pos: [0.732, BOTTOM_SHELF_Y, -2.295],
    rotY: 0.34,
    fitAxis: 'y',
    targetSize: 0.102,
  },
  {
    url: '/assets/models/bandages.glb',
    name: 'shelf_bandages_roll_small',
    pos: [0.758, BOTTOM_SHELF_Y, -2.215],
    rotY: -0.52,
    fitAxis: 'y',
    targetSize: 0.074,
  },
];

function buildStyledMaterial(
  rawMat: THREE.Material,
  maxAniso: number,
  disposables: Array<{ dispose: () => void }>,
  sharedPalette: Map<string, THREE.Material>,
): THREE.Material {
  const std = rawMat as THREE.MeshStandardMaterial;
  const matName = (std.name || '').toLowerCase();
  const map = std.map ?? null;

  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = Math.min(maxAniso, 8);
    disposables.push(map);
    const lambert = new THREE.MeshLambertMaterial({
      map,
      color: linearHex(0xffffff),
      emissive: linearHex(0x3a2b34),
      emissiveIntensity: 0.15,
      side: THREE.FrontSide,
    });
    rawMat.dispose();
    disposables.push(lambert);
    return lambert;
  }

  // Handle transparent glass shell on tonic_bottle.glb so inner red medicine shows through
  if (matName.includes('glass')) {
    rawMat.dispose();
    const cached = sharedPalette.get('glass');
    if (cached) return cached;
    const glassMat = new THREE.MeshLambertMaterial({
      color: linearHex(0xe8f5ff),
      emissive: linearHex(0x7ca3bf),
      emissiveIntensity: 0.22,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      side: THREE.FrontSide,
    });
    sharedPalette.set('glass', glassMat);
    disposables.push(glassMat);
    return glassMat;
  }

  if (matName.includes('liquid')) {
    rawMat.dispose();
    const cached = sharedPalette.get('liquid');
    if (cached) return cached;
    const liquidMat = new THREE.MeshLambertMaterial({
      color: linearHex(0xe85a72),
      emissive: linearHex(0x611928),
      emissiveIntensity: 0.28,
      side: THREE.FrontSide,
    });
    sharedPalette.set('liquid', liquidMat);
    disposables.push(liquidMat);
    return liquidMat;
  }

  // Remap Quaternius flat PBR materials into warm pastel-lit MeshLambertMaterials matching bedroom cel shading
  let cacheKey: string | null = null;
  let color = std.color ? std.color.clone() : new THREE.Color(0xffffff);
  let emissive = 0x3b2c35;
  let emissiveIntensity = 0.22;

  if (matName.includes('white')) {
    cacheKey = 'white';
    color = new THREE.Color(linearHex(0xf4eef2));
    emissive = 0x4c4048;
    emissiveIntensity = 0.24;
  } else if (matName.includes('red')) {
    cacheKey = 'red';
    color = new THREE.Color(linearHex(0xde4758));
    emissive = 0x5c1824;
    emissiveIntensity = 0.26;
  } else if (matName.includes('lightgrey')) {
    cacheKey = 'lightgrey';
    color = new THREE.Color(linearHex(0xd4cdd6));
    emissive = 0x403844;
    emissiveIntensity = 0.2;
  } else if (matName.includes('grey')) {
    cacheKey = 'grey';
    color = new THREE.Color(linearHex(0x8b8191));
    emissive = 0x2f2936;
    emissiveIntensity = 0.18;
  } else if (matName.includes('black')) {
    cacheKey = 'black';
    color = new THREE.Color(linearHex(0x3a303d));
    emissive = 0x1b1520;
    emissiveIntensity = 0.15;
  } else if (matName.includes('brown')) {
    cacheKey = 'brown';
    color = new THREE.Color(linearHex(0xd49a6a));
    emissive = 0x4a2e19;
    emissiveIntensity = 0.22;
  }

  rawMat.dispose();
  if (cacheKey) {
    const cached = sharedPalette.get(cacheKey);
    if (cached) return cached;
  }

  const lambert = new THREE.MeshLambertMaterial({
    color,
    emissive: linearHex(emissive),
    emissiveIntensity,
    side: THREE.FrontSide,
  });
  if (cacheKey) sharedPalette.set(cacheKey, lambert);
  disposables.push(lambert);
  return lambert;
}

/**
 * Loads free CC0 medical kit, medicine bottle, and bandage GLB assets into the
 * 2x2 hanging wall cubby shelf (mesh_260) above the 4-drawer cabinet.
 */
export function createMedicalShelfRig(opts: MedicalShelfRigOptions): MedicalShelfRigController {
  const {
    roomRoot,
    maxAniso,
    normalMatFront,
    normalMatDouble,
    meshEntries,
    onAssetLoaded,
    loadingManager,
  } = opts;

  const group = new THREE.Group();
  group.name = 'MedicalShelfGroup';
  roomRoot.add(group);

  let disposed = false;
  const disposables: Array<{ dispose: () => void }> = [];
  const addedEntries: MeshNormalEntry[] = [];
  const transparentMeshes: THREE.Mesh[] = [];
  const origMatMap = new Map<THREE.Mesh, THREE.Material>();

  const registerSolidMesh = (mesh: THREE.Mesh, doubleSided = false, litMatOverride?: THREE.Material) => {
    const isArr = Array.isArray(mesh.material);
    const litMats =
      litMatOverride && !isArr
        ? [litMatOverride]
        : isArr
          ? (mesh.material as THREE.Material[])
          : [mesh.material as THREE.Material];
    const normalMat = doubleSided ? normalMatDouble : normalMatFront;
    const normalMats = litMats.map(() => normalMat);
    const entry: MeshNormalEntry = { mesh, isArray: isArr, litMats, normalMats };
    meshEntries.push(entry);
    addedEntries.push(entry);
  };

  const loader = createGltfLoader(loadingManager);
  const templateCache = new Map<string, Promise<THREE.Group>>();
  const sharedPalette = new Map<string, THREE.Material>();

  const loadTemplate = (url: string): Promise<THREE.Group> => {
    const existing = templateCache.get(url);
    if (existing) return existing;
    const promise = new Promise<THREE.Group>((resolve, reject) => {
      loader.load(
        url,
        (gltf) => {
          const root = gltf.scene;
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
              return buildStyledMaterial(raw, maxAniso, disposables, sharedPalette);
            });
            m.material = Array.isArray(m.material) ? nextMats : nextMats[0];
            m.castShadow = false;
            m.receiveShadow = true;
            disposables.push(m.geometry);
          });
          resolve(root);
        },
        undefined,
        reject,
      );
    });
    templateCache.set(url, promise);
    return promise;
  };

  const propPromises: Promise<void>[] = [];

  for (let i = 0; i < SHELF_PROPS.length; i++) {
    const spec = SHELF_PROPS[i];
    const p = loadTemplate(spec.url)
      .then((template) => {
        if (disposed) return;

        const propRoot = template.clone(true);
        propRoot.name = spec.name;

        propRoot.updateMatrixWorld(true);
        const rawBox = new THREE.Box3().setFromObject(propRoot);
        const rawSize = new THREE.Vector3();
        const rawCenter = new THREE.Vector3();
        rawBox.getSize(rawSize);
        rawBox.getCenter(rawCenter);

        const denom = Math.max(0.0001, spec.fitAxis === 'x' ? rawSize.x : rawSize.y);
        const scale = spec.targetSize / denom;

        const anchor = new THREE.Group();
        anchor.name = `${spec.name}_anchor`;
        anchor.position.set(spec.pos[0], spec.pos[1] + 0.0005, spec.pos[2]);
        anchor.rotation.y = spec.rotY;

        propRoot.scale.setScalar(scale);
        propRoot.position.set(
          -rawCenter.x * scale,
          -rawBox.min.y * scale,
          -rawCenter.z * scale,
        );
        anchor.add(propRoot);
        group.add(anchor);
        anchor.updateMatrixWorld(true);
        anchor.traverse((obj) => {
          obj.matrixAutoUpdate = false;
          const m = obj as THREE.Mesh;
          if (m.isMesh && m.visible) {
            const mat = Array.isArray(m.material) ? m.material[0] : m.material;
            if (!Array.isArray(m.material) && mat) {
              origMatMap.set(m, mat);
            }
            if (mat && mat.transparent && !mat.depthWrite) {
              transparentMeshes.push(m);
            } else {
              registerSolidMesh(m, false);
            }
          }
        });

        onAssetLoaded?.();
      })
      .catch((err) => {
        console.error(`Failed to load ${spec.url}:`, err);
      });
    propPromises.push(p);
  }

  // Once all 8 shelf props have resolved, bake untextured solid-color meshes into shared-material batches
  // so the 2x2 medical cubby renders in ~7 merged draw calls instead of ~30+ individual sub-meshes per pass.
  const readyPromise = Promise.allSettled(propPromises).then(() => {
    if (disposed || group.children.length === 0) return;

    group.updateMatrixWorld(true);
    const groupInvMatrix = new THREE.Matrix4().copy(group.matrixWorld).invert();
    const relMatrix = new THREE.Matrix4();
    const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const meshesToBatch: Array<{ mesh: THREE.Mesh; origMat: THREE.Material }> = [];

    group.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh || !m.visible || Array.isArray(m.material)) return;
      const origMat = origMatMap.get(m) ?? (m.material as THREE.Material);
      const lambert = origMat as THREE.MeshLambertMaterial;
      if ((lambert.transparent && !lambert.depthWrite) || lambert.map) return;
      meshesToBatch.push({ mesh: m, origMat });
    });

    if (meshesToBatch.length <= 1) return;

    const unregisterMesh = (targetMesh: THREE.Mesh) => {
      for (let i = addedEntries.length - 1; i >= 0; i--) {
        if (addedEntries[i].mesh === targetMesh) {
          const entry = addedEntries[i];
          addedEntries.splice(i, 1);
          const idx = meshEntries.indexOf(entry);
          if (idx >= 0) meshEntries.splice(idx, 1);
        }
      }
    };

    for (let i = 0; i < meshesToBatch.length; i++) {
      const { mesh: m, origMat } = meshesToBatch[i];
      const rawGeo = m.geometry;
      const baked = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
      if (!baked.getAttribute('normal')) {
        baked.computeVertexNormals();
      }
      // Keep only position + normal so mismatched GLB UV/tangent/color attributes never prevent batching
      for (const attrName of Object.keys(baked.attributes)) {
        if (attrName !== 'position' && attrName !== 'normal') {
          baked.deleteAttribute(attrName);
        }
      }
      relMatrix.multiplyMatrices(groupInvMatrix, m.matrixWorld);
      baked.applyMatrix4(relMatrix);

      let bucket = buckets.get(origMat);
      if (!bucket) {
        bucket = [];
        buckets.set(origMat, bucket);
      }
      bucket.push(baked);
      unregisterMesh(m);
      origMatMap.delete(m);
      m.parent?.remove(m);
    }

    // Prune anchors/groups that no longer hold any remaining meshes (e.g. textured or glass parts stay intact)
    for (let i = group.children.length - 1; i >= 0; i--) {
      const child = group.children[i];
      let hasRemainingMesh = false;
      child.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) hasRemainingMesh = true;
      });
      if (!hasRemainingMesh) {
        group.remove(child);
      }
    }

    let batchIdx = 0;
    for (const [mat, geos] of buckets.entries()) {
      const mergedGeo = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
      if (geos.length > 1) {
        for (let i = 0; i < geos.length; i++) {
          geos[i].dispose();
        }
      }
      if (!mergedGeo) continue;
      disposables.push(mergedGeo);
      const mergedMesh = new THREE.Mesh(mergedGeo, mat);
      mergedMesh.name = `medical_shelf_batch_${batchIdx++}`;
      mergedMesh.castShadow = false;
      mergedMesh.receiveShadow = true;
      mergedMesh.matrixAutoUpdate = false;
      group.add(mergedMesh);
      registerSolidMesh(mergedMesh, false, mat);
    }

    group.updateMatrixWorld(true);
    group.matrixAutoUpdate = false;
    onAssetLoaded?.();
  });

  return {
    group,
    transparentMeshes,
    waitReady() {
      return Promise.race([
        readyPromise,
        new Promise<void>((resolve) => window.setTimeout(resolve, 2500)),
      ]);
    },
    dispose() {
      disposed = true;
      origMatMap.clear();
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
