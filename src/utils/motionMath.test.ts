import test from 'node:test';
import assert from 'node:assert/strict';
import { computeExpDampAlpha } from './motionMath';

function simulateDamping(ratePerSec: number, hz: number, totalSec: number): number {
  const steps = Math.round(hz * totalSec);
  const dt = 1 / hz;
  let value = 0;
  for (let i = 0; i < steps; i++) {
    const a = computeExpDampAlpha(ratePerSec, dt);
    value += (1 - value) * a;
  }
  return value;
}

test('computeExpDampAlpha produces identical real-time convergence at 60Hz, 120Hz, 144Hz, and 240Hz', () => {
  const targetAt60 = simulateDamping(5.65, 60, 0.5);
  const targetAt120 = simulateDamping(5.65, 120, 0.5);
  const targetAt144 = simulateDamping(5.65, 144, 0.5);
  const targetAt240 = simulateDamping(5.65, 240, 0.5);

  assert.ok(Math.abs(targetAt120 - targetAt60) < 1e-6);
  assert.ok(Math.abs(targetAt144 - targetAt60) < 1e-6);
  assert.ok(Math.abs(targetAt240 - targetAt60) < 1e-6);
});

test('computeExpDampAlpha guards non-positive inputs safely', () => {
  assert.equal(computeExpDampAlpha(5.65, 0), 0);
  assert.equal(computeExpDampAlpha(5.65, -0.1), 0);
  assert.equal(computeExpDampAlpha(0, 0.016), 0);
});
