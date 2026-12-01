import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { isBookPageStateEqual, isPoseMatch } from './navGuards';

test('isPoseMatch returns true when position and target are within epsilon', () => {
  const posA = new THREE.Vector3(1.0, 2.0, 3.0);
  const targetA = new THREE.Vector3(-1.0, 0.5, 0.25);
  const posB = new THREE.Vector3(1.001, 2.001, 3.001);
  const targetB = new THREE.Vector3(-1.001, 0.501, 0.251);

  assert.equal(isPoseMatch(posA, targetA, posB, targetB), true);
});

test('isPoseMatch returns false when either position or target differs significantly', () => {
  const posA = new THREE.Vector3(1.0, 2.0, 3.0);
  const targetA = new THREE.Vector3(-1.0, 0.5, 0.25);
  const posB = new THREE.Vector3(1.05, 2.0, 3.0);
  const targetB = new THREE.Vector3(-1.0, 0.5, 0.25);

  assert.equal(isPoseMatch(posA, targetA, posB, targetB), false);
  assert.equal(
    isPoseMatch(posA, targetA, posA.clone(), new THREE.Vector3(-1.05, 0.5, 0.25)),
    false,
  );
});

test('isBookPageStateEqual compares page and totalPages strictly', () => {
  assert.equal(isBookPageStateEqual({ page: 1, totalPages: 6 }, { page: 1, totalPages: 6 }), true);
  assert.equal(isBookPageStateEqual({ page: 1, totalPages: 6 }, { page: 2, totalPages: 6 }), false);
  assert.equal(isBookPageStateEqual({ page: 1, totalPages: 6 }, { page: 1, totalPages: 9 }), false);
});
