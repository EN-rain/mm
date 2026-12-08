import * as THREE from 'three';
import type { MeshNormalEntry } from '../types/scene';

export interface StaticNormalBatch {
  /** Dedicated lightweight scene containing at most 2 world-baked indexed static normal meshes (FrontSide + DoubleSide). */
  scene: THREE.Scene;
  /** Visible dynamic subtree roots (e.g. hardcover book, smartphone rig) rendered after the static batch. */
  dynamicRoots: THREE.Object3D[];
  /** MeshNormalEntry records belonging to dynamic/unbatched meshes whose materials must still be swapped. */
  dynamicEntries: MeshNormalEntry[];
  /** Total meshEntries.length at build time so callers can safely fall back if new meshes arrive before rebuild. */
  sourceMeshCount: number;
  /** Number of static source meshes collapsed into the 2 static draw calls. */
  batchedSourceMeshCount: number;
  /** Number of GPU draw calls issued by the static normal batch (0, 1, or 2). */
  staticDrawCallCount: number;
  /** Incrementally registers newly loaded Stage 2 dynamic subtrees (e.g. phoneRig, avatar) without re-baking static room geometry. */
  syncDynamicSubtrees: (
    meshEntries: readonly MeshNormalEntry[],
    dynamicRoots: ReadonlyArray<THREE.Object3D | null | undefined>,
  ) => void;
  dispose: () => void;
}

export interface BuildStaticNormalBatchOptions {
  meshEntries: readonly MeshNormalEntry[];
  normalMatFront: THREE.Material;
  normalMatDouble: THREE.Material;
  dynamicRoots: ReadonlyArray<THREE.Object3D | null | undefined>;
  hiddenObjects?: ReadonlyArray<THREE.Object3D | null | undefined>;
}

interface IndexedNormalSlice {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  vertexCount: number;
}

const _tmpVec = new THREE.Vector3();
const _tmpNorm = new THREE.Vector3();
const _tmpNormalMat = new THREE.Matrix3();

function isDescendantOfAny(obj: THREE.Object3D, roots: ReadonlySet<THREE.Object3D>): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (roots.has(cur)) return true;
    cur = cur.parent;
  }
  return false;
}

function isVisibleInHierarchy(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

/**
 * Extracts a world-baked, INDEXED geometry slice containing ONLY `position` and `normal`
 * Float32 attributes for Pass 2 (`MeshNormalMaterial`).
 *
 * Key lossless properties:
 * 1) De-quantizes KHR_mesh_quantization normalized Int16Array/Int8Array attributes into Float32
 *    BEFORE applying `matrixWorld`, preventing 16-bit integer overflow/clamping outside [-1, 1].
 * 2) Preserves shared vertex indexing (avoiding ~3.5x vertex bloat and preserving the GPU's
 *    post-transform vertex cache).
 * 3) Reverses triangle index winding (i1 <-> i2) on negatively-scaled FrontSide meshes so
 *    backface culling matches the unmerged draw identically.
 */
function bakeIndexedNormalSlice(
  sourceGeo: THREE.BufferGeometry,
  matrixWorld: THREE.Matrix4,
  start: number,
  count: number,
  reverseWindingForFrontSide: boolean,
): IndexedNormalSlice | null {
  const posAttr = sourceGeo.getAttribute('position');
  if (!posAttr || count <= 0) return null;

  const idxAttr = sourceGeo.getIndex();
  const hasIndex = idxAttr !== null;
  const maxAvailable = hasIndex ? idxAttr.count : posAttr.count;
  const clampedStart = Math.max(0, Math.min(start, maxAvailable));
  const clampedCount = Math.min(count, maxAvailable - clampedStart);
  const triIndexCount = Math.floor(clampedCount / 3) * 3;
  if (triIndexCount <= 0) return null;

  let normAttr = sourceGeo.getAttribute('normal');
  let tempGeoForNormals: THREE.BufferGeometry | null = null;
  if (!normAttr) {
    tempGeoForNormals = sourceGeo.clone();
    tempGeoForNormals.computeVertexNormals();
    normAttr = tempGeoForNormals.getAttribute('normal');
  }

  _tmpNormalMat.getNormalMatrix(matrixWorld);

  const isFullMeshSlice = clampedStart === 0 && triIndexCount === maxAvailable;
  let positions: Float32Array;
  let normals: Float32Array;
  let indices: Uint32Array;
  let vertexCount: number;

  if (isFullMeshSlice) {
    // Fast path (99% of meshes): transform each unique source vertex exactly once
    vertexCount = posAttr.count;
    positions = new Float32Array(vertexCount * 3);
    normals = new Float32Array(vertexCount * 3);

    for (let v = 0; v < vertexCount; v++) {
      const o = v * 3;
      _tmpVec.set(posAttr.getX(v), posAttr.getY(v), posAttr.getZ(v)).applyMatrix4(matrixWorld);
      positions[o] = _tmpVec.x;
      positions[o + 1] = _tmpVec.y;
      positions[o + 2] = _tmpVec.z;

      if (normAttr) {
        _tmpNorm
          .set(normAttr.getX(v), normAttr.getY(v), normAttr.getZ(v))
          .applyMatrix3(_tmpNormalMat)
          .normalize();
        normals[o] = _tmpNorm.x;
        normals[o + 1] = _tmpNorm.y;
        normals[o + 2] = _tmpNorm.z;
      }
    }

    indices = new Uint32Array(triIndexCount);
    if (hasIndex) {
      for (let i = 0; i < triIndexCount; i++) {
        indices[i] = idxAttr.getX(i);
      }
    } else {
      for (let i = 0; i < triIndexCount; i++) {
        indices[i] = i;
      }
    }
  } else {
    // Sub-group slice path (multi-material meshes): emit only unique vertices referenced by this group
    const remap = new Int32Array(posAttr.count);
    remap.fill(-1);
    const uniqueSrcIndices: number[] = [];
    indices = new Uint32Array(triIndexCount);

    for (let i = 0; i < triIndexCount; i++) {
      const srcIdx = hasIndex ? idxAttr.getX(clampedStart + i) : clampedStart + i;
      let mapped = remap[srcIdx];
      if (mapped === -1) {
        mapped = uniqueSrcIndices.length;
        remap[srcIdx] = mapped;
        uniqueSrcIndices.push(srcIdx);
      }
      indices[i] = mapped;
    }

    vertexCount = uniqueSrcIndices.length;
    positions = new Float32Array(vertexCount * 3);
    normals = new Float32Array(vertexCount * 3);

    for (let v = 0; v < vertexCount; v++) {
      const srcIdx = uniqueSrcIndices[v];
      const o = v * 3;
      _tmpVec
        .set(posAttr.getX(srcIdx), posAttr.getY(srcIdx), posAttr.getZ(srcIdx))
        .applyMatrix4(matrixWorld);
      positions[o] = _tmpVec.x;
      positions[o + 1] = _tmpVec.y;
      positions[o + 2] = _tmpVec.z;

      if (normAttr) {
        _tmpNorm
          .set(normAttr.getX(srcIdx), normAttr.getY(srcIdx), normAttr.getZ(srcIdx))
          .applyMatrix3(_tmpNormalMat)
          .normalize();
        normals[o] = _tmpNorm.x;
        normals[o + 1] = _tmpNorm.y;
        normals[o + 2] = _tmpNorm.z;
      }
    }
  }

  if (tempGeoForNormals) {
    tempGeoForNormals.dispose();
  }

  if (reverseWindingForFrontSide) {
    for (let i = 0; i < triIndexCount; i += 3) {
      const tmp = indices[i + 1];
      indices[i + 1] = indices[i + 2];
      indices[i + 2] = tmp;
    }
  }

  return { positions, normals, indices, vertexCount };
}

/**
 * Packs an array of indexed normal slices directly into one contiguous indexed BufferGeometry
 * (using Uint16Array when <= 65,535 unique vertices, else Uint32Array) with zero intermediate
 * BufferGeometry allocations or vertex un-indexing bloat.
 */
function packIndexedSlices(slices: readonly IndexedNormalSlice[]): THREE.BufferGeometry | null {
  if (slices.length === 0) return null;

  let totalVerts = 0;
  let totalIndices = 0;
  for (let i = 0; i < slices.length; i++) {
    totalVerts += slices[i].vertexCount;
    totalIndices += slices[i].indices.length;
  }
  if (totalVerts === 0 || totalIndices === 0) return null;

  const outPositions = new Float32Array(totalVerts * 3);
  const outNormals = new Float32Array(totalVerts * 3);
  const useUint16 = totalVerts <= 65535;
  const outIndices = useUint16 ? new Uint16Array(totalIndices) : new Uint32Array(totalIndices);

  let vertOffset = 0;
  let idxOffset = 0;
  for (let s = 0; s < slices.length; s++) {
    const slice = slices[s];
    outPositions.set(slice.positions, vertOffset * 3);
    outNormals.set(slice.normals, vertOffset * 3);

    const srcIdx = slice.indices;
    for (let i = 0; i < srcIdx.length; i++) {
      outIndices[idxOffset + i] = srcIdx[i] + vertOffset;
    }

    vertOffset += slice.vertexCount;
    idxOffset += srcIdx.length;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(outPositions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(outNormals, 3));
  geo.setIndex(new THREE.BufferAttribute(outIndices, 1));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Losslessly collapses all static solid room/furniture meshes for Pass 2 (`normalRT`) into
 * at most 2 indexed, world-baked draw calls (`normalMatFront` + `normalMatDouble`), while
 * keeping dynamic animated subtrees (book, smartphone, avatar) in `dynamicEntries` / `dynamicRoots`.
 */
export function buildStaticNormalBatch(opts: BuildStaticNormalBatchOptions): StaticNormalBatch {
  const { meshEntries, normalMatFront, normalMatDouble, dynamicRoots, hiddenObjects } = opts;

  const dynamicRootSet = new Set<THREE.Object3D>();
  const validDynamicRoots: THREE.Object3D[] = [];
  for (let i = 0; i < dynamicRoots.length; i++) {
    const r = dynamicRoots[i];
    if (r && !dynamicRootSet.has(r)) {
      dynamicRootSet.add(r);
      validDynamicRoots.push(r);
    }
  }

  const hiddenSet = new Set<THREE.Object3D>();
  if (hiddenObjects) {
    for (let i = 0; i < hiddenObjects.length; i++) {
      const h = hiddenObjects[i];
      if (h) hiddenSet.add(h);
    }
  }

  const frontSlices: IndexedNormalSlice[] = [];
  const doubleSlices: IndexedNormalSlice[] = [];
  const dynamicEntries: MeshNormalEntry[] = [];
  let batchedSourceMeshCount = 0;

  for (let i = 0; i < meshEntries.length; i++) {
    const entry = meshEntries[i];
    const mesh = entry.mesh;

    // Keep dynamic subtrees, skinned meshes, and visibility-toggled entries unbatched
    if (
      (mesh as THREE.SkinnedMesh).isSkinnedMesh ||
      entry.visibilityRoot ||
      isDescendantOfAny(mesh, dynamicRootSet)
    ) {
      dynamicEntries.push(entry);
      continue;
    }

    // Explicitly hidden objects are skipped in Pass 2
    if (isDescendantOfAny(mesh, hiddenSet) || !isVisibleInHierarchy(mesh)) {
      continue;
    }

    const geo = mesh.geometry;
    if (!geo || !geo.getAttribute('position')) {
      dynamicEntries.push(entry);
      continue;
    }

    // Ensure every normal material used by this entry is one of our 2 static normal materials
    let allStandardNormalMats = true;
    for (let m = 0; m < entry.normalMats.length; m++) {
      const nm = entry.normalMats[m];
      if (nm !== normalMatFront && nm !== normalMatDouble) {
        allStandardNormalMats = false;
        break;
      }
    }
    if (!allStandardNormalMats) {
      dynamicEntries.push(entry);
      continue;
    }

    const negDet = mesh.matrixWorld.determinant() < 0;
    const totalVerts = geo.getIndex() ? geo.getIndex()!.count : geo.getAttribute('position').count;
    let addedAnySlice = false;

    if (entry.isArray && geo.groups.length > 0) {
      for (let g = 0; g < geo.groups.length; g++) {
        const grp = geo.groups[g];
        const nm = entry.normalMats[grp.materialIndex ?? 0] ?? normalMatDouble;
        const isFront = nm === normalMatFront;
        const slice = bakeIndexedNormalSlice(
          geo,
          mesh.matrixWorld,
          grp.start,
          grp.count,
          isFront && negDet,
        );
        if (slice) {
          if (isFront) frontSlices.push(slice);
          else doubleSlices.push(slice);
          addedAnySlice = true;
        }
      }
    } else {
      const nm = entry.normalMats[0] ?? normalMatDouble;
      const isFront = nm === normalMatFront;
      const slice = bakeIndexedNormalSlice(
        geo,
        mesh.matrixWorld,
        0,
        totalVerts,
        isFront && negDet,
      );
      if (slice) {
        if (isFront) frontSlices.push(slice);
        else doubleSlices.push(slice);
        addedAnySlice = true;
      }
    }

    if (addedAnySlice) {
      batchedSourceMeshCount += 1;
    } else {
      dynamicEntries.push(entry);
    }
  }

  const normalScene = new THREE.Scene();
  normalScene.matrixWorldAutoUpdate = false;

  const ownedGeos: THREE.BufferGeometry[] = [];
  let staticDrawCallCount = 0;

  const addPackedBucket = (
    slices: readonly IndexedNormalSlice[],
    mat: THREE.Material,
    name: string,
  ) => {
    const packed = packIndexedSlices(slices);
    if (!packed) return;
    ownedGeos.push(packed);
    const mesh = new THREE.Mesh(packed, mat);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.updateMatrixWorld(true);
    mesh.matrixAutoUpdate = false;
    normalScene.add(mesh);
    staticDrawCallCount += 1;
  };

  addPackedBucket(frontSlices, normalMatFront, 'static_normal_batch_front');
  addPackedBucket(doubleSlices, normalMatDouble, 'static_normal_batch_double');

  const dynamicEntrySet = new Set<MeshNormalEntry>(dynamicEntries);

  const batch: StaticNormalBatch = {
    scene: normalScene,
    dynamicRoots: validDynamicRoots,
    dynamicEntries,
    sourceMeshCount: meshEntries.length,
    batchedSourceMeshCount,
    staticDrawCallCount,
    syncDynamicSubtrees(nextMeshEntries, nextDynamicRoots) {
      validDynamicRoots.length = 0;
      dynamicRootSet.clear();
      for (let i = 0; i < nextDynamicRoots.length; i++) {
        const r = nextDynamicRoots[i];
        if (r && !dynamicRootSet.has(r)) {
          dynamicRootSet.add(r);
          validDynamicRoots.push(r);
        }
      }
      for (let i = batch.sourceMeshCount; i < nextMeshEntries.length; i++) {
        const entry = nextMeshEntries[i];
        if (!dynamicEntrySet.has(entry)) {
          dynamicEntrySet.add(entry);
          dynamicEntries.push(entry);
        }
      }
      batch.sourceMeshCount = nextMeshEntries.length;
    },
    dispose() {
      for (let i = 0; i < ownedGeos.length; i++) {
        ownedGeos[i].dispose();
      }
      ownedGeos.length = 0;
      normalScene.clear();
    },
  };
  return batch;
}
