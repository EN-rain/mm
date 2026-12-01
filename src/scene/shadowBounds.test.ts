import test from 'node:test';
import assert from 'node:assert/strict';
import { doesAabbIntersectSphere } from './shadowBounds';

test('doesAabbIntersectSphere returns true when sphere center is inside box', () => {
  assert.equal(doesAabbIntersectSphere(-1, -1, -1, 1, 1, 1, 0, 0, 0, 1.72), true);
});

test('doesAabbIntersectSphere returns true when box touches sphere boundary', () => {
  assert.equal(doesAabbIntersectSphere(1, 0, 0, 2, 1, 1, -0.5, 0.5, 0.5, 1.5), true);
});

test('doesAabbIntersectSphere returns false for distant furniture outside spotlight radius', () => {
  // Kotatsu at (1.19, 2.46, 0.56) vs windowSun at (-3.26, 3.64, 0.22), distance ~1.86
  assert.equal(
    doesAabbIntersectSphere(0.5, 2.0, 0.0, 1.9, 2.5, 1.2, -3.26, 3.64, 0.22, 1.86),
    false,
  );
  // Speaker at (-1.36, 2.77, -2.08) vs windowSun (-3.26, 3.64, 0.22)
  assert.equal(
    doesAabbIntersectSphere(-1.5, 2.7, -2.2, -1.2, 2.9, -1.9, -3.26, 3.64, 0.22, 1.86),
    false,
  );
});

test('doesAabbIntersectSphere returns true for sill/floorboard meshes overlapping spotlight range', () => {
  assert.equal(
    doesAabbIntersectSphere(-2.64, 2.09, -2.4, 2.64, 2.11, 2.4, -3.26, 3.64, 0.22, 1.86),
    true,
  );
});

test('doesAabbIntersectSphere rejects invalid boxes and non-positive radii', () => {
  assert.equal(doesAabbIntersectSphere(2, 0, 0, 1, 1, 1, 0, 0, 0, 5), false);
  assert.equal(doesAabbIntersectSphere(0, 0, 0, 1, 1, 1, 0, 0, 0, 0), false);
  assert.equal(doesAabbIntersectSphere(0, 0, 0, 1, 1, 1, Number.NaN, 0, 0, 2), false);
});
