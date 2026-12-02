import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CORE_PRELOAD_ASSETS,
  SECONDARY_PRELOAD_ASSETS,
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

test('two-stage preload split keeps critical core lean and disjoint from secondary props', () => {
  const coreUrls = new Set(CORE_PRELOAD_ASSETS.map((a) => a.url));
  const secondaryUrls = new Set(SECONDARY_PRELOAD_ASSETS.map((a) => a.url));
  assert.equal(coreUrls.size + secondaryUrls.size, STARTUP_PRELOAD_ASSETS.length);
  for (const url of coreUrls) {
    assert.equal(secondaryUrls.has(url), false, `Duplicate across stages: ${url}`);
  }
  assert.ok(coreUrls.has('/assets/mita_bedroom.glb'));
  assert.ok(coreUrls.has('/assets/models/kotatsu.glb'));
  assert.ok(coreUrls.has('/assets/models/upright_piano.glb'));
  assert.ok(coreUrls.has('/assets/raiden_shogun_statue.glb'));
  assert.ok(coreUrls.has('/assets/models/teacup.glb'));
  assert.ok(secondaryUrls.has('/assets/mita_hand_phone.glb'));
  assert.ok(secondaryUrls.has('/assets/raiden_shogun_smol.glb?v=7'));

  const coreTotalBytes = CORE_PRELOAD_ASSETS.reduce((sum, a) => sum + a.estimatedBytes, 0);
  assert.ok(coreTotalBytes < 3_500_000, `Expected lean Stage 1 core (<3.5MB), got ${coreTotalBytes}`);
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
