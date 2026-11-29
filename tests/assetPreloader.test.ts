import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STARTUP_PRELOAD_ASSETS,
  computeByteProgress,
  formatMegabytes,
} from '../src/scene/assetPreloader';

test('startup preload manifest includes core bedroom, kotatsu, piano, statue, and artwork assets without duplicates', () => {
  const urls = STARTUP_PRELOAD_ASSETS.map((a) => a.url);
  assert.equal(new Set(urls).size, urls.length);
  assert.ok(urls.includes('/assets/mita_bedroom.glb'));
  assert.ok(urls.includes('/assets/models/kotatsu.glb'));
  assert.ok(urls.includes('/assets/models/upright_piano.glb'));
  assert.ok(urls.includes('/assets/raiden_shogun_statue.glb'));
  assert.ok(urls.includes('/assets/window-scenery.webp?v=1'));
});

test('computeByteProgress computes accurate clamped byte totals and fraction', () => {
  const half = computeByteProgress([500, 0], [1000, 1000]);
  assert.equal(half.loadedBytes, 500);
  assert.equal(half.totalBytes, 2000);
  assert.equal(half.fraction, 0.25);

  const clamped = computeByteProgress([1500, 1000], [1000, 1000]);
  assert.equal(clamped.loadedBytes, 2000);
  assert.equal(clamped.totalBytes, 2000);
  assert.equal(clamped.fraction, 1);

  assert.equal(formatMegabytes(2.5 * 1024 * 1024), '2.5');
});
