import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CORE_PRELOAD_ASSETS,
  SECONDARY_PRELOAD_ASSETS,
  STARTUP_PRELOAD_ASSETS,
  computeByteProgress,
  formatMegabytes,
} from './assetPreloader';

test('visible room props are included in CORE_PRELOAD_ASSETS before reveal completes', () => {
  const coreUrls = new Set(CORE_PRELOAD_ASSETS.map((asset) => asset.url));
  const requiredVisibleProps = [
    '/assets/mita_bedroom.glb',
    '/assets/models/kotatsu.glb',
    '/assets/models/teacup.glb',
    '/assets/speaker.glb',
    '/assets/raiden_shogun_statue.glb',
    '/assets/models/upright_piano.glb',
    '/assets/models/bunny_slippers.glb',
    '/assets/models/house_slippers.glb',
    '/assets/aircon.glb',
    '/assets/frames/sakura-shrine.webp',
    '/assets/frames/starry-rooftop.webp',
    '/assets/frames/coastal-train.webp',
    '/assets/frames/music-atelier.webp',
    '/assets/frames/botanical-moon.webp',
    '/assets/frames/cat-vinyl.webp',
  ];

  for (const url of requiredVisibleProps) {
    assert.equal(coreUrls.has(url), true, `Expected ${url} to be in CORE_PRELOAD_ASSETS`);
  }
});

test('CORE_PRELOAD_ASSETS and SECONDARY_PRELOAD_ASSETS do not overlap', () => {
  const coreUrls = new Set(CORE_PRELOAD_ASSETS.map((asset) => asset.url));
  const secondaryUrls = new Set(SECONDARY_PRELOAD_ASSETS.map((asset) => asset.url));

  for (const url of secondaryUrls) {
    assert.equal(coreUrls.has(url), false, `Unexpected duplicate preload asset: ${url}`);
  }
  assert.equal(STARTUP_PRELOAD_ASSETS.length, CORE_PRELOAD_ASSETS.length + SECONDARY_PRELOAD_ASSETS.length);
});

test('computeByteProgress clamps fractions between 0 and 1 cleanly', () => {
  assert.deepEqual(computeByteProgress([0, 0], [100, 100]), {
    loadedBytes: 0,
    totalBytes: 200,
    fraction: 0,
  });
  assert.deepEqual(computeByteProgress([50, 150], [100, 100]), {
    loadedBytes: 150,
    totalBytes: 200,
    fraction: 0.75,
  });
  assert.equal(formatMegabytes(1024 * 1024 * 2.5), '2.5');
});
