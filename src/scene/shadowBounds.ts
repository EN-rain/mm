import * as THREE from 'three';

/**
 * Pure geometric intersection test between an axis-aligned bounding box and a sphere.
 * Used to cull redundant `receiveShadow` / `castShadow` flags on meshes completely outside
 * a localized SpotLight's zero-attenuation radius.
 */
export function doesAabbIntersectSphere(
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
): boolean {
  if (
    !Number.isFinite(minX) ||
    !Number.isFinite(minY) ||
    !Number.isFinite(minZ) ||
    !Number.isFinite(maxX) ||
    !Number.isFinite(maxY) ||
    !Number.isFinite(maxZ) ||
    !Number.isFinite(cx) ||
    !Number.isFinite(cy) ||
    !Number.isFinite(cz) ||
    !Number.isFinite(radius) ||
    radius <= 0 ||
    maxX < minX ||
    maxY < minY ||
    maxZ < minZ
  ) {
    return false;
  }

  const closestX = cx < minX ? minX : cx > maxX ? maxX : cx;
  const closestY = cy < minY ? minY : cy > maxY ? maxY : cy;
  const closestZ = cz < minZ ? minZ : cz > maxZ ? maxZ : cz;

  const dx = cx - closestX;
  const dy = cy - closestY;
  const dz = cz - closestZ;

  return dx * dx + dy * dy + dz * dz <= radius * radius;
}

const _tmpWorldBox = new THREE.Box3();

/**
 * Disables `receiveShadow` and `castShadow` on static meshes whose world bounding box lies
 * strictly outside `maxDistance` from `lightPos`. Eliminates redundant multi-tap PCF shadow-map
 * fragment evaluations (`#define USE_SHADOWMAP`) across distant geometry with zero visual change.
 */
export function pruneDistantShadowFlags(
  roots: ReadonlyArray<THREE.Object3D | null | undefined>,
  lightPos: THREE.Vector3,
  maxDistance: number,
): number {
  let prunedCount = 0;
  for (let i = 0; i < roots.length; i++) {
    const root = roots[i];
    if (!root) continue;
    root.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh || (!m.receiveShadow && !m.castShadow) || !m.geometry) return;
      if (!m.geometry.boundingBox) {
        m.geometry.computeBoundingBox();
      }
      if (!m.geometry.boundingBox) return;
      _tmpWorldBox.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld);
      const inRange = doesAabbIntersectSphere(
        _tmpWorldBox.min.x,
        _tmpWorldBox.min.y,
        _tmpWorldBox.min.z,
        _tmpWorldBox.max.x,
        _tmpWorldBox.max.y,
        _tmpWorldBox.max.z,
        lightPos.x,
        lightPos.y,
        lightPos.z,
        maxDistance,
      );
      if (!inRange) {
        m.receiveShadow = false;
        m.castShadow = false;
        prunedCount += 1;
      }
    });
  }
  return prunedCount;
}
