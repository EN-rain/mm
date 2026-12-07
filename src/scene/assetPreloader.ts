import * as THREE from 'three';

export interface PreloadAssetSpec {
  url: string;
  kind: 'glb' | 'image';
  /** Fallback byte size when a server omits Content-Length (e.g. chunked transfer). */
  estimatedBytes: number;
  label: string;
}

export interface PreloadProgressSnapshot {
  loadedBytes: number;
  totalBytes: number;
  completedAssets: number;
  totalAssets: number;
  /** Real progress fraction in [0, 1]. */
  fraction: number;
  activeLabel: string;
}

/**
 * Stage 1 critical core assets loaded before the intro reveal opens the 3D bedroom:
 * architecture, centerpiece kotatsu & teacup, upright piano, desk speaker, windowsill statue,
 * bench slippers, wall gallery prints, window scenery, and desktop wallpaper.
 */
export const CORE_PRELOAD_ASSETS: readonly PreloadAssetSpec[] = [
  { url: '/assets/mita_bedroom.glb', kind: 'glb', estimatedBytes: 623_136, label: 'Bedroom architecture' },
  { url: '/assets/models/upright_piano.glb', kind: 'glb', estimatedBytes: 565_284, label: 'Upright piano' },
  { url: '/assets/raiden_shogun_statue.glb', kind: 'glb', estimatedBytes: 356_120, label: 'Windowsill statue' },
  { url: '/assets/window-scenery.webp?v=1', kind: 'image', estimatedBytes: 249_570, label: 'Window sky scenery' },
  { url: '/assets/models/house_slippers.glb', kind: 'glb', estimatedBytes: 157_824, label: 'Entryway slippers' },
  { url: '/assets/frames/sakura-shrine.webp', kind: 'image', estimatedBytes: 154_472, label: 'Wall artwork' },
  { url: '/assets/models/kotatsu.glb', kind: 'glb', estimatedBytes: 145_336, label: 'Kotatsu centerpiece' },
  { url: '/assets/models/teacup.glb', kind: 'glb', estimatedBytes: 141_748, label: 'Ceramic teacup' },
  { url: '/assets/frames/starry-rooftop.webp', kind: 'image', estimatedBytes: 124_222, label: 'Wall artwork' },
  { url: '/assets/frames/coastal-train.webp', kind: 'image', estimatedBytes: 120_000, label: 'Wall artwork' },
  { url: '/assets/frames/music-atelier.webp', kind: 'image', estimatedBytes: 105_000, label: 'Wall artwork' },
  { url: '/assets/frames/botanical-moon.webp', kind: 'image', estimatedBytes: 105_000, label: 'Wall artwork' },
  { url: '/assets/frames/cat-vinyl.webp', kind: 'image', estimatedBytes: 105_000, label: 'Wall artwork' },
  { url: '/assets/desktop-wallpaper.webp?v=4', kind: 'image', estimatedBytes: 95_000, label: 'Desktop wallpaper' },
  { url: '/assets/models/bunny_slippers.glb', kind: 'glb', estimatedBytes: 21_856, label: 'Entryway slippers' },
  { url: '/assets/models/first_aid_kit.glb', kind: 'glb', estimatedBytes: 21_928, label: 'Shelf props' },
  { url: '/assets/models/tonic_bottle.glb', kind: 'glb', estimatedBytes: 16_472, label: 'Shelf props' },
  { url: '/assets/models/medicine_box.glb', kind: 'glb', estimatedBytes: 12_268, label: 'Shelf props' },
  { url: '/assets/models/first_aid_kit_hard.glb', kind: 'glb', estimatedBytes: 11_160, label: 'Shelf props' },
  { url: '/assets/models/medicine_bottle.glb', kind: 'glb', estimatedBytes: 10_640, label: 'Shelf props' },
  { url: '/assets/models/pill_bottle.glb', kind: 'glb', estimatedBytes: 10_632, label: 'Shelf props' },
  { url: '/assets/speaker.glb', kind: 'glb', estimatedBytes: 29_080, label: 'Desk speaker' },
  { url: '/assets/aircon.glb', kind: 'glb', estimatedBytes: 8_668, label: 'Wall air conditioner' },
  { url: '/assets/models/bandages.glb', kind: 'glb', estimatedBytes: 6_832, label: 'Shelf props' },
];

/**
 * Stage 2 off-screen interactive assets streamed quietly after reveal completes
 * (Explore avatar & Contacts smartphone sleeve).
 */
export const SECONDARY_PRELOAD_ASSETS: readonly PreloadAssetSpec[] = [
  { url: '/assets/raiden_sleeve_hd.webp?v=6', kind: 'image', estimatedBytes: 96_000, label: 'Phone sleeve texture' },
  { url: '/assets/mita_hand_phone.glb', kind: 'glb', estimatedBytes: 28_424, label: 'Interactive phone' },
  { url: '/assets/raiden_shogun_smol.glb?v=7', kind: 'glb', estimatedBytes: 1_990_000, label: 'Explore avatar' },
];

/**
 * Complete catalog of startup and secondary 3D bedroom assets.
 */
export const STARTUP_PRELOAD_ASSETS: readonly PreloadAssetSpec[] = [
  ...CORE_PRELOAD_ASSETS,
  ...SECONDARY_PRELOAD_ASSETS,
];

export function formatMegabytes(bytes: number): string {
  const mb = Math.max(0, bytes) / (1024 * 1024);
  return mb.toFixed(1);
}

export function computeByteProgress(
  loadedPerAsset: readonly number[],
  totalPerAsset: readonly number[],
): { loadedBytes: number; totalBytes: number; fraction: number } {
  let loadedBytes = 0;
  let totalBytes = 0;
  for (let i = 0; i < totalPerAsset.length; i++) {
    const t = Math.max(1, totalPerAsset[i]);
    const l = Math.min(t, Math.max(0, loadedPerAsset[i] ?? 0));
    loadedBytes += l;
    totalBytes += t;
  }
  const fraction = totalBytes > 0 ? Math.min(1, Math.max(0, loadedBytes / totalBytes)) : 1;
  return { loadedBytes, totalBytes, fraction };
}

function concatUint8Arrays(chunks: Uint8Array[], totalLength: number): Uint8Array {
  const out = new Uint8Array(totalLength);
  let offset = 0;
  for (let i = 0; i < chunks.length; i++) {
    out.set(chunks[i], offset);
    offset += chunks[i].byteLength;
  }
  return out;
}

function decodeBlobToImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const blobUrl = URL.createObjectURL(blob);
    let revoked = false;
    const revokeNow = () => {
      if (!revoked) {
        revoked = true;
        URL.revokeObjectURL(blobUrl);
      }
    };
    img.decoding = 'async';
    img.onload = () => {
      const done = () => {
        if (typeof window !== 'undefined') {
          window.setTimeout(revokeNow, 15000);
        } else {
          setTimeout(revokeNow, 15000);
        }
        resolve(img);
      };
      if (typeof img.decode === 'function') {
        img.decode().then(done, done);
      } else {
        done();
      }
    };
    img.onerror = () => {
      revokeNow();
      reject(new Error('Failed to decode preloaded image.'));
    };
    img.src = blobUrl;
  });
}

async function fetchAssetWithStreamingProgress(
  spec: PreloadAssetSpec,
  signal: AbortSignal,
  onBytes: (loaded: number, total: number) => void,
): Promise<ArrayBuffer | HTMLImageElement | null> {
  const existing = THREE.Cache.get(spec.url);
  if (existing !== undefined) {
    onBytes(spec.estimatedBytes, spec.estimatedBytes);
    return existing as ArrayBuffer | HTMLImageElement;
  }

  const res = await fetch(spec.url, { signal, credentials: 'same-origin' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} loading ${spec.url}`);
  }
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html')) {
    throw new Error(`Unexpected HTML response loading ${spec.url}`);
  }

  const hasContentEncoding = Boolean(res.headers.get('content-encoding'));
  const headerLen = Number.parseInt(res.headers.get('content-length') ?? '', 10);
  const expectedTotal =
    !hasContentEncoding && Number.isFinite(headerLen) && headerLen > 0
      ? headerLen
      : spec.estimatedBytes;

  let bytes: Uint8Array;
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    let runningTotal = expectedTotal;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(value);
        received += value.byteLength;
        if (received > runningTotal) runningTotal = received;
        onBytes(received, runningTotal);
      }
    }

    bytes = concatUint8Arrays(chunks, received);
    onBytes(received, Math.max(received, 1));
  } else {
    const buf = await res.arrayBuffer();
    bytes = new Uint8Array(buf);
    onBytes(bytes.byteLength, Math.max(bytes.byteLength, 1));
  }

  if (spec.kind === 'glb') {
    // Verify binary glTF 2.0 magic header ("glTF" = 0x67, 0x6c, 0x54, 0x46) so SPA HTML fallbacks never poison THREE.Cache
    if (
      bytes.byteLength < 12 ||
      bytes[0] !== 0x67 ||
      bytes[1] !== 0x6c ||
      bytes[2] !== 0x54 ||
      bytes[3] !== 0x46
    ) {
      throw new Error(`Invalid binary GLB header for ${spec.url}`);
    }
    const arrayBuffer =
      bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
        ? (bytes.buffer as ArrayBuffer)
        : (bytes.slice().buffer as ArrayBuffer);
    THREE.Cache.add(spec.url, arrayBuffer);
    return arrayBuffer;
  }

  const mimeType = res.headers.get('content-type') || 'image/webp';
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mimeType });
  const img = await decodeBlobToImage(blob);
  THREE.Cache.add(spec.url, img);
  return img;
}

/**
 * Streams and caches all startup 3D GLBs and textures in parallel into THREE.Cache
 * with real byte-accurate progress reporting.
 */
export async function preloadStartupAssets(
  onProgress: (snapshot: PreloadProgressSnapshot) => void,
  signal: AbortSignal,
  assets: readonly PreloadAssetSpec[] = STARTUP_PRELOAD_ASSETS,
): Promise<void> {
  THREE.Cache.enabled = true;

  const totalAssets = assets.length;
  const loadedPerAsset = new Array<number>(totalAssets).fill(0);
  const totalPerAsset = assets.map((a) => Math.max(1, a.estimatedBytes));
  let completedAssets = 0;
  let activeLabel = assets[0]?.label ?? '3D scene';
  let lastEmitMs = 0;

  const emit = (force = false) => {
    if (signal.aborted) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!force && now - lastEmitMs < 40) return;
    lastEmitMs = now;
    const { loadedBytes, totalBytes, fraction } = computeByteProgress(
      loadedPerAsset,
      totalPerAsset,
    );
    onProgress({
      loadedBytes,
      totalBytes,
      completedAssets,
      totalAssets,
      fraction,
      activeLabel,
    });
  };

  emit(true);

  // Limit concurrent browser fetches to 6 so critical large GLBs finish swiftly without head-of-line stalling
  const concurrency = 6;
  let nextIdx = 0;

  const worker = async () => {
    while (!signal.aborted) {
      const idx = nextIdx++;
      if (idx >= totalAssets) return;
      const spec = assets[idx];
      activeLabel = spec.label;

      try {
        await fetchAssetWithStreamingProgress(spec, signal, (loaded, total) => {
          loadedPerAsset[idx] = loaded;
          totalPerAsset[idx] = Math.max(1, total);
          emit(false);
        });
      } catch (err) {
        if (signal.aborted) return;
        console.warn(`Preload skipped for ${spec.url}:`, err);
        loadedPerAsset[idx] = totalPerAsset[idx];
      }

      completedAssets += 1;
      emit(completedAssets === totalAssets);
    }
  };

  const workers = Array.from({ length: Math.min(concurrency, totalAssets) }, () => worker());
  await Promise.all(workers);
  emit(true);
}
