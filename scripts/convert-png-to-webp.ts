import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

export interface ConvertPngToWebpOptions {
  /** Root assets directory to scan recursively (default: `public/assets`). */
  assetsDir?: string;
  /** Minimum file size in bytes required to consider a PNG "large" (default: 10 KB / 10240 bytes). */
  minBytes?: number;
  /** WebP quality setting from 1 to 100 (default: 82). */
  quality?: number;
  /** Compression effort from 0 to 6 (default: 6). */
  effort?: number;
  /** Use lossless WebP compression (default: false). */
  lossless?: boolean;
  /** Write WebP even if output size is not smaller than the source PNG (default: false). */
  force?: boolean;
  /** Simulate conversion without writing WebP files or modifying source files (default: false). */
  dryRun?: boolean;
  /** Update explicit `/assets/.../*.png` references in `src/` and `index.html` (default: true). */
  updateReferences?: boolean;
  /** Remove original `.png` file after conversion (default: false). */
  deleteOriginals?: boolean;
  /** Root project directory used for relative path logging and reference scanning. */
  projectRoot?: string;
}

export interface ConvertedAssetRecord {
  pngPath: string;
  webpPath: string;
  publicPngUrl: string;
  publicWebpUrl: string;
  originalBytes: number;
  webpBytes: number;
  savedBytes: number;
  savedPercent: number;
  written: boolean;
}

export interface ConversionSummary {
  scannedPngCount: number;
  eligibleLargePngCount: number;
  convertedCount: number;
  skippedNoSavingsCount: number;
  totalOriginalBytes: number;
  totalWebpBytes: number;
  totalSavedBytes: number;
  updatedReferenceFiles: string[];
  records: ConvertedAssetRecord[];
}

export const DEFAULT_MIN_BYTES = 10 * 1024; // 10 KB
export const DEFAULT_WEBP_QUALITY = 82;

/**
 * Recursively discovers all `.png` files under `dir` whose byte size is >= `minBytes`.
 */
export async function findLargePngAssets(
  dir: string,
  minBytes: number = DEFAULT_MIN_BYTES,
): Promise<{ allPngPaths: string[]; largePngs: Array<{ filePath: string; bytes: number }> }> {
  const allPngPaths: string[] = [];
  const largePngs: Array<{ filePath: string; bytes: number }> = [];

  async function walk(currentDir: string): Promise<void> {
    let entries;
    try {
      entries = await fs.readdir(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.isFile() && /\.png$/i.test(entry.name)) {
        allPngPaths.push(fullPath);
        const stat = await fs.stat(fullPath);
        if (stat.size >= minBytes) {
          largePngs.push({ filePath: fullPath, bytes: stat.size });
        }
      }
    }
  }

  await walk(dir);
  largePngs.sort((a, b) => b.bytes - a.bytes);
  return { allPngPaths, largePngs };
}

/**
 * Converts a single PNG file to WebP format and returns conversion metrics.
 */
export async function convertPngFileToWebp(
  pngPath: string,
  options: {
    quality?: number;
    effort?: number;
    lossless?: boolean;
    force?: boolean;
    dryRun?: boolean;
    deleteOriginals?: boolean;
    publicRootDir?: string;
  } = {},
): Promise<ConvertedAssetRecord> {
  const quality = options.quality ?? DEFAULT_WEBP_QUALITY;
  const effort = options.effort ?? 6;
  const lossless = options.lossless ?? false;
  const force = options.force ?? false;
  const dryRun = options.dryRun ?? false;
  const deleteOriginals = options.deleteOriginals ?? false;

  const sourceBuf = await fs.readFile(pngPath);
  const originalBytes = sourceBuf.byteLength;
  const webpPath = pngPath.replace(/\.png$/i, '.webp');

  const webpBuf = await sharp(sourceBuf)
    .webp({
      quality,
      effort,
      lossless,
      smartSubsample: true,
    })
    .toBuffer();

  const webpBytes = webpBuf.byteLength;
  const savedBytes = originalBytes - webpBytes;
  const savedPercent =
    originalBytes > 0 ? Number(((savedBytes / originalBytes) * 100).toFixed(1)) : 0;

  const shouldWrite = force || webpBytes < originalBytes;
  if (shouldWrite && !dryRun) {
    await fs.writeFile(webpPath, webpBuf);
    if (deleteOriginals) {
      await fs.unlink(pngPath);
    }
  }

  const publicRoot = options.publicRootDir ?? path.resolve(process.cwd(), 'public');
  const relPng = path.relative(publicRoot, pngPath).split(path.sep).join('/');
  const relWebp = path.relative(publicRoot, webpPath).split(path.sep).join('/');

  return {
    pngPath,
    webpPath,
    publicPngUrl: `/${relPng}`,
    publicWebpUrl: `/${relWebp}`,
    originalBytes,
    webpBytes,
    savedBytes: shouldWrite ? Math.max(0, savedBytes) : 0,
    savedPercent: shouldWrite ? savedPercent : 0,
    written: shouldWrite,
  };
}

/**
 * Updates explicit string literal references (e.g. `'/assets/foo/bar.png'`) across `src/` and `index.html`
 * for all converted assets. Dynamic template literals (such as `/assets/chemquest/elements/${symbol}.png`)
 * are naturally left untouched unless their exact static path appears.
 */
export async function updateCodebaseAssetReferences(
  records: ConvertedAssetRecord[],
  options: { projectRoot?: string; dryRun?: boolean } = {},
): Promise<string[]> {
  const projectRoot = options.projectRoot ?? process.cwd();
  const dryRun = options.dryRun ?? false;
  const activeRecords = records.filter((r) => r.written);
  if (activeRecords.length === 0) return [];

  const candidateFiles: string[] = [];
  const indexHtmlPath = path.join(projectRoot, 'index.html');
  try {
    await fs.access(indexHtmlPath);
    candidateFiles.push(indexHtmlPath);
  } catch {
    // Ignore if index.html is absent
  }

  async function collectSourceFiles(dir: string): Promise<void> {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await collectSourceFiles(fullPath);
      } else if (
        entry.isFile() &&
        /\.(?:ts|tsx|js|jsx|css|html)$/i.test(entry.name) &&
        !/\.test\.tsx?$/i.test(entry.name)
      ) {
        candidateFiles.push(fullPath);
      }
    }
  }

  await collectSourceFiles(path.join(projectRoot, 'src'));

  const updatedFiles: string[] = [];
  for (const filePath of candidateFiles) {
    const originalContent = await fs.readFile(filePath, 'utf8');
    let nextContent = originalContent;

    for (const record of activeRecords) {
      if (nextContent.includes(record.publicPngUrl)) {
        nextContent = nextContent.split(record.publicPngUrl).join(record.publicWebpUrl);
      }
    }

    if (nextContent !== originalContent) {
      updatedFiles.push(path.relative(projectRoot, filePath).split(path.sep).join('/'));
      if (!dryRun) {
        await fs.writeFile(filePath, nextContent, 'utf8');
      }
    }
  }

  return updatedFiles;
}

/**
 * Batch-converts all large PNG assets under `public/assets/` to WebP and optionally updates references.
 */
export async function convertLargePngAssetsInDir(
  options: ConvertPngToWebpOptions = {},
): Promise<ConversionSummary> {
  const projectRoot = options.projectRoot ?? process.cwd();
  const assetsDir = options.assetsDir ?? path.join(projectRoot, 'public', 'assets');
  const publicRootDir = path.join(projectRoot, 'public');
  const minBytes = options.minBytes ?? DEFAULT_MIN_BYTES;
  const updateReferences = options.updateReferences ?? true;

  const { allPngPaths, largePngs } = await findLargePngAssets(assetsDir, minBytes);

  const records: ConvertedAssetRecord[] = [];
  let convertedCount = 0;
  let skippedNoSavingsCount = 0;
  let totalOriginalBytes = 0;
  let totalWebpBytes = 0;
  let totalSavedBytes = 0;

  for (const item of largePngs) {
    const record = await convertPngFileToWebp(item.filePath, {
      quality: options.quality,
      effort: options.effort,
      lossless: options.lossless,
      force: options.force,
      dryRun: options.dryRun,
      deleteOriginals: options.deleteOriginals,
      publicRootDir,
    });
    records.push(record);

    if (record.written) {
      convertedCount++;
      totalOriginalBytes += record.originalBytes;
      totalWebpBytes += record.webpBytes;
      totalSavedBytes += record.savedBytes;
    } else {
      skippedNoSavingsCount++;
    }
  }

  const updatedReferenceFiles = updateReferences
    ? await updateCodebaseAssetReferences(records, {
        projectRoot,
        dryRun: options.dryRun,
      })
    : [];

  return {
    scannedPngCount: allPngPaths.length,
    eligibleLargePngCount: largePngs.length,
    convertedCount,
    skippedNoSavingsCount,
    totalOriginalBytes,
    totalWebpBytes,
    totalSavedBytes,
    updatedReferenceFiles,
    records,
  };
}

function formatKilobytes(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function parseCliArgs(argv: string[]): ConvertPngToWebpOptions {
  const opts: ConvertPngToWebpOptions = {};

  for (const arg of argv) {
    if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--lossless') {
      opts.lossless = true;
    } else if (arg === '--force') {
      opts.force = true;
    } else if (arg === '--no-update-refs') {
      opts.updateReferences = false;
    } else if (arg === '--update-refs') {
      opts.updateReferences = true;
    } else if (arg === '--delete-originals') {
      opts.deleteOriginals = true;
    } else if (arg.startsWith('--min-kb=')) {
      const kb = Number.parseFloat(arg.slice('--min-kb='.length));
      if (Number.isFinite(kb) && kb >= 0) {
        opts.minBytes = Math.round(kb * 1024);
      }
    } else if (arg.startsWith('--quality=')) {
      const q = Number.parseInt(arg.slice('--quality='.length), 10);
      if (Number.isFinite(q) && q >= 1 && q <= 100) {
        opts.quality = q;
      }
    } else if (arg.startsWith('--dir=')) {
      opts.assetsDir = path.resolve(process.cwd(), arg.slice('--dir='.length));
    }
  }

  return opts;
}

async function runCli(): Promise<void> {
  const cliOptions = parseCliArgs(process.argv.slice(2));
  const minKb = ((cliOptions.minBytes ?? DEFAULT_MIN_BYTES) / 1024).toFixed(1);
  const modeLabel = cliOptions.dryRun ? '[DRY RUN] ' : '';

  console.log(
    `${modeLabel}Scanning public/assets/ for PNG assets >= ${minKb} KB (quality=${cliOptions.quality ?? DEFAULT_WEBP_QUALITY})...`,
  );

  const summary = await convertLargePngAssetsInDir(cliOptions);

  for (const rec of summary.records) {
    if (!rec.written) continue;
    console.log(
      `  ✓ ${rec.publicPngUrl} (${formatKilobytes(rec.originalBytes)}) -> ${rec.publicWebpUrl} (${formatKilobytes(rec.webpBytes)}, -${rec.savedPercent}%)`,
    );
  }

  const totalPct =
    summary.totalOriginalBytes > 0
      ? ((summary.totalSavedBytes / summary.totalOriginalBytes) * 100).toFixed(1)
      : '0.0';

  console.log('\n--- PNG to WebP Conversion Summary ---');
  console.log(`Total PNGs scanned:       ${summary.scannedPngCount}`);
  console.log(`Eligible large PNGs:      ${summary.eligibleLargePngCount}`);
  console.log(`Converted to WebP:        ${summary.convertedCount}`);
  console.log(`Original footprint:       ${formatKilobytes(summary.totalOriginalBytes)}`);
  console.log(`Optimized WebP footprint: ${formatKilobytes(summary.totalWebpBytes)}`);
  console.log(`Total footprint saved:    ${formatKilobytes(summary.totalSavedBytes)} (-${totalPct}%)`);
  if (summary.updatedReferenceFiles.length > 0) {
    console.log(`Updated references in:    ${summary.updatedReferenceFiles.join(', ')}`);
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  runCli().catch((err) => {
    console.error('Failed to convert PNG assets to WebP:', err);
    process.exitCode = 1;
  });
}
