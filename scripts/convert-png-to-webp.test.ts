import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import {
  convertLargePngAssetsInDir,
  findLargePngAssets,
  parseCliArgs,
} from './convert-png-to-webp';

describe('scripts/convert-png-to-webp', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('parses CLI flags accurately', () => {
    const parsed = parseCliArgs([
      '--dry-run',
      '--min-kb=25',
      '--quality=80',
      '--delete-originals',
      '--no-update-refs',
    ]);
    expect(parsed.dryRun).toBe(true);
    expect(parsed.minBytes).toBe(25 * 1024);
    expect(parsed.quality).toBe(80);
    expect(parsed.deleteOriginals).toBe(true);
    expect(parsed.updateReferences).toBe(false);
  });

  it('converts large PNGs to smaller WebP files, skips tiny PNGs, and updates source references', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'webp-convert-test-'));
    tempDirs.push(tmpRoot);

    const assetsDir = path.join(tmpRoot, 'public', 'assets', 'sample');
    const srcDir = path.join(tmpRoot, 'src');
    await fs.mkdir(assetsDir, { recursive: true });
    await fs.mkdir(srcDir, { recursive: true });

    // Create a large uncompressed/low-compression 400x400 gradient PNG (> 8 KB)
    const width = 400;
    const height = 400;
    const rawPixels = Buffer.alloc(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        rawPixels[idx] = (x * 17 + y * 3) & 255;
        rawPixels[idx + 1] = (y * 13 + x * 5) & 255;
        rawPixels[idx + 2] = ((x ^ y) * 19) & 255;
        rawPixels[idx + 3] = 255;
      }
    }

    const largePngPath = path.join(assetsDir, 'hero-banner.png');
    await sharp(rawPixels, { raw: { width, height, channels: 4 } })
      .png({ compressionLevel: 0 })
      .toFile(largePngPath);

    // Create a tiny 8x8 PNG (< 1 KB) that should be ignored by threshold
    const tinyPngPath = path.join(assetsDir, 'tiny-icon.png');
    await sharp({
      create: { width: 8, height: 8, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 1 } },
    })
      .png()
      .toFile(tinyPngPath);

    // Create a sample source file referencing both assets
    const sampleComponentPath = path.join(srcDir, 'Sample.tsx');
    await fs.writeFile(
      sampleComponentPath,
      `export const HERO = '/assets/sample/hero-banner.png';\nexport const TINY = '/assets/sample/tiny-icon.png';\n`,
      'utf8',
    );

    const { allPngPaths, largePngs } = await findLargePngAssets(assetsDir, 4 * 1024);
    expect(allPngPaths).toHaveLength(2);
    expect(largePngs).toHaveLength(1);
    expect(largePngs[0].filePath).toBe(largePngPath);

    const summary = await convertLargePngAssetsInDir({
      projectRoot: tmpRoot,
      assetsDir,
      minBytes: 4 * 1024,
      quality: 82,
      updateReferences: true,
    });

    expect(summary.scannedPngCount).toBe(2);
    expect(summary.eligibleLargePngCount).toBe(1);
    expect(summary.convertedCount).toBe(1);
    expect(summary.totalSavedBytes).toBeGreaterThan(0);

    const expectedWebpPath = path.join(assetsDir, 'hero-banner.webp');
    const webpStat = await fs.stat(expectedWebpPath);
    expect(webpStat.size).toBeGreaterThan(0);
    expect(webpStat.size).toBeLessThan(largePngs[0].bytes);

    const updatedSource = await fs.readFile(sampleComponentPath, 'utf8');
    expect(updatedSource).toContain("'/assets/sample/hero-banner.webp'");
    expect(updatedSource).toContain("'/assets/sample/tiny-icon.png'");
  });
});
