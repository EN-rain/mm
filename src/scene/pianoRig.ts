import * as THREE from 'three';
import type { MeshNormalEntry } from '../types/scene';
import { linearHex } from './colorUtils';
import { createGltfLoader } from './gltfLoaderFactory';

export interface PianoRigController {
  group: THREE.Group;
  dispose: () => void;
}

interface PianoRigOptions {
  roomRoot: THREE.Object3D;
  /** Exact top surface Y of the wooden floorboards in roomRoot-local space. */
  floorY: number;
  maxAniso: number;
  normalMatDouble: THREE.MeshNormalMaterial;
  meshEntries: MeshNormalEntry[];
  onAssetLoaded?: () => void;
  loadingManager?: THREE.LoadingManager;
}

const PIANO_GLB_URL = '/assets/models/upright_piano.glb';

/**
 * Loads the CC-BY-4.0 Upright Piano + Stool GLB into the empty (+X, -Z) corner
 * on the left corner side below the wall-mounted air conditioner (X = 2.6435, Y = 2.34, Z = 0),
 * with its back flush against the +X wall and keys/stool facing -X into the room.
 */
export function createPianoRig(opts: PianoRigOptions): PianoRigController {
  const {
    roomRoot,
    floorY,
    maxAniso,
    normalMatDouble,
    meshEntries,
    onAssetLoaded,
    loadingManager,
  } = opts;

  const group = new THREE.Group();
  group.name = 'CornerUprightPianoGroup';
  roomRoot.add(group);

  let disposed = false;
  const disposables: Array<{ dispose: () => void }> = [];
  const addedEntries: MeshNormalEntry[] = [];

  const registerSolidMesh = (mesh: THREE.Mesh) => {
    const isArr = Array.isArray(mesh.material);
    const litMats = isArr ? (mesh.material as THREE.Material[]) : [mesh.material as THREE.Material];
    const normalMats = litMats.map(() => normalMatDouble);
    const entry: MeshNormalEntry = { mesh, isArray: isArr, litMats, normalMats };
    meshEntries.push(entry);
    addedEntries.push(entry);
  };

  const loader = createGltfLoader(loadingManager);
  loader.load(
    PIANO_GLB_URL,
    (gltf) => {
      if (disposed) return;
      const pianoRoot = gltf.scene;
      pianoRoot.name = 'upright_piano_glb_root';

      const pianoMatCache = new Map<string, THREE.MeshLambertMaterial>();
      pianoRoot.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (!m.isMesh) return;
        const srcMats = Array.isArray(m.material) ? m.material : [m.material];
        const nextMats = srcMats.map((raw) => {
          const std = raw as THREE.MeshStandardMaterial;
          const cached = pianoMatCache.get(std.uuid);
          if (cached) {
            return cached;
          }
          const matName = (std.name || '').toLowerCase();
          const map = std.map ?? null;
          if (map) {
            map.colorSpace = THREE.SRGBColorSpace;
            map.anisotropy = Math.min(maxAniso, 8);
            disposables.push(map);
          }

          // Brighten keys slightly from their 0.28 PBR factor so ivory keys read crisply under anime cel lighting
          const isKeys = matName.includes('key');
          const lambert = new THREE.MeshLambertMaterial({
            name: std.name ? `piano_${std.name}` : 'piano_mat',
            map,
            color: linearHex(isKeys ? 0xf2edf0 : 0xffffff),
            emissive: linearHex(0x362832),
            emissiveIntensity: isKeys ? 0.14 : 0.18,
            side: THREE.DoubleSide,
          });
          pianoMatCache.set(std.uuid, lambert);
          raw.dispose();
          disposables.push(lambert);
          return lambert;
        });

        m.material = Array.isArray(m.material) ? nextMats : nextMats[0];
        m.castShadow = false;
        m.receiveShadow = true;
      });

      // Rotate PI around Y so piano back (raw -X) sits against +X wall and keys/stool face -X into bedroom
      const anchor = new THREE.Group();
      anchor.name = 'upright_piano_anchor';
      pianoRoot.rotation.y = Math.PI;
      anchor.add(pianoRoot);
      anchor.updateMatrixWorld(true);

      const rawBox = new THREE.Box3().setFromObject(anchor);
      const rawSize = new THREE.Vector3();
      rawBox.getSize(rawSize);

      // Realistic 1.18m upright piano height (~1.54m wide, leaving ~1m clearance below the Y=2.18 aircon)
      const targetHeight = 1.18;
      const scale = targetHeight / Math.max(0.001, rawSize.y);
      pianoRoot.scale.setScalar(scale);
      anchor.updateMatrixWorld(true);

      const scaledBox = new THREE.Box3().setFromObject(anchor);
      const scaledCenterZ = (scaledBox.min.z + scaledBox.max.z) * 0.5;

      // Seat back flush at X = 2.620 (2.35cm inside +X wall plane 2.6435, clear of baseboard),
      // bottom flush on floorboards (floorY), and tucked cleanly into the left (-Z) corner below the aircon (Z = -1.56)
      anchor.position.set(
        2.620 - scaledBox.max.x,
        floorY - scaledBox.min.y,
        -1.56 - scaledCenterZ,
      );
      group.add(anchor);
      group.updateMatrixWorld(true);

      // upright_piano.glb uses KHR_mesh_quantization (normalized Int16Array positions), so keep its
      // 4 original meshes intact without mutating quantized vertex buffers via applyMatrix4.
      const trackedGeos = new Set<THREE.BufferGeometry>();
      group.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.isMesh) {
          if (m.geometry && !trackedGeos.has(m.geometry)) {
            trackedGeos.add(m.geometry);
            disposables.push(m.geometry);
          }
          registerSolidMesh(m);
        }
        obj.matrixAutoUpdate = false;
      });

      onAssetLoaded?.();
    },
    undefined,
    (err) => {
      console.error('Failed to load upright_piano.glb:', err);
    },
  );

  return {
    group,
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
