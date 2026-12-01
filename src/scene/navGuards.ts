import type * as THREE from 'three';
import type { BookPageState } from '../types/scene';

export function isPoseMatch(
  posA: Pick<THREE.Vector3, 'distanceToSquared'>,
  targetA: Pick<THREE.Vector3, 'distanceToSquared'>,
  posB: THREE.Vector3,
  targetB: THREE.Vector3,
  epsSq = 1e-4,
): boolean {
  return (
    posA.distanceToSquared(posB) < epsSq &&
    targetA.distanceToSquared(targetB) < epsSq
  );
}

export function isBookPageStateEqual(a: BookPageState, b: BookPageState): boolean {
  return a.page === b.page && a.totalPages === b.totalPages;
}
