import { describe, expect, it } from 'vitest';
import { createTextureRemapPool } from './textureRemapClient';

describe('textureRemapClient hybrid worker pool', () => {
  it('remaps pink and curtain pixels accurately when Web Workers are unavailable', async () => {
    const pool = createTextureRemapPool(2);
    try {
      const pinkPixels = new Uint8ClampedArray(new ArrayBuffer(16));
      pinkPixels.set([
        245, 160, 185, 255,
        245, 160, 185, 255,
        245, 160, 185, 255,
        245, 160, 185, 255,
      ]);
      const remappedPink = await pool.remap({
        kind: 'pink',
        pixels: pinkPixels,
        width: 2,
        height: 2,
        materialName: 'mat_160',
      });
      expect(remappedPink.length).toBe(16);
      expect(remappedPink[2]).toBeGreaterThan(remappedPink[0]);

      const curtainPixels = new Uint8ClampedArray(new ArrayBuffer(16));
      curtainPixels.set([
        200, 190, 210, 255,
        200, 190, 210, 255,
        200, 190, 210, 255,
        200, 190, 210, 255,
      ]);
      const remappedCurtain = await pool.remap({
        kind: 'curtain',
        pixels: curtainPixels,
        width: 2,
        height: 2,
        materialName: 'mat_70',
      });
      expect(remappedCurtain.length).toBe(16);
      expect(remappedCurtain[2]).toBeGreaterThan(remappedCurtain[0]);
    } finally {
      pool.dispose();
    }
  });
});
