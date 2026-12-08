import { remapContrastCurtainPixels, remapPinkObjectPixels } from './textureRemap';
import type {
  TextureRemapWorkerRequest,
  TextureRemapWorkerResponse,
} from './textureRemap.worker';

export interface TextureRemapJob {
  kind: 'pink' | 'curtain';
  pixels: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
  materialName: string;
}

export interface TextureRemapPool {
  remap: (job: TextureRemapJob) => Promise<Uint8ClampedArray<ArrayBuffer>>;
  dispose: () => void;
}

interface PendingJob {
  id: number;
  kind: 'pink' | 'curtain';
  width: number;
  height: number;
  materialName: string;
  resolve: (pixels: Uint8ClampedArray<ArrayBuffer>) => void;
  fallbackCopy: Uint8ClampedArray<ArrayBuffer> | null;
}

interface WorkerSlot {
  worker: Worker;
  busy: boolean;
  activeJobId: number | null;
}

function runSyncFallback(job: TextureRemapJob): Uint8ClampedArray<ArrayBuffer> {
  if (job.kind === 'curtain') {
    remapContrastCurtainPixels(job.pixels, job.width, job.height);
  } else {
    remapPinkObjectPixels(job.pixels, job.width, job.height, job.materialName);
  }
  return job.pixels;
}

/**
 * Hybrid Web Worker pool for parallel off-main-thread texture pixel remapping.
 * Transfers ImageData ArrayBuffers zero-copy to dedicated module workers when
 * supported, and falls back cleanly to main-thread execution otherwise.
 */
export function createTextureRemapPool(maxWorkers = 2): TextureRemapPool {
  const slots: WorkerSlot[] = [];
  const pendingById = new Map<number, PendingJob>();
  const queued: Array<{
    job: TextureRemapJob;
    resolve: (pixels: Uint8ClampedArray<ArrayBuffer>) => void;
  }> = [];
  let nextJobId = 1;
  let disposed = false;

  const canSpawnWorkers =
    typeof window !== 'undefined' &&
    typeof Worker !== 'undefined' &&
    typeof URL !== 'undefined';

  const hwConcurrency =
    typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
      ? navigator.hardwareConcurrency
      : 2;
  const workerCount = canSpawnWorkers
    ? Math.max(1, Math.min(maxWorkers, Math.max(1, hwConcurrency - 1)))
    : 0;

  const drainQueue = () => {
    if (disposed) return;
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      if (slot.busy) continue;
      const next = queued.shift();
      if (!next) return;
      dispatchToSlot(slot, next.job, next.resolve);
    }
  };

  const dispatchToSlot = (
    slot: WorkerSlot,
    job: TextureRemapJob,
    resolve: (pixels: Uint8ClampedArray<ArrayBuffer>) => void,
  ) => {
    const id = nextJobId++;
    slot.busy = true;
    slot.activeJobId = id;

    // Extract tightly-sized ArrayBuffer to transfer zero-copy to worker thread
    const buffer =
      job.pixels.byteOffset === 0 && job.pixels.byteLength === job.pixels.buffer.byteLength
        ? job.pixels.buffer
        : job.pixels.slice().buffer;

    pendingById.set(id, {
      id,
      kind: job.kind,
      width: job.width,
      height: job.height,
      materialName: job.materialName,
      resolve,
      fallbackCopy: null,
    });

    const msg: TextureRemapWorkerRequest = {
      id,
      kind: job.kind,
      buffer,
      width: job.width,
      height: job.height,
      materialName: job.materialName,
    };

    try {
      slot.worker.postMessage(msg, [buffer]);
    } catch {
      pendingById.delete(id);
      slot.busy = false;
      slot.activeJobId = null;
      resolve(runSyncFallback(job));
      drainQueue();
    }
  };

  for (let i = 0; i < workerCount; i++) {
    try {
      const worker = new Worker(new URL('./textureRemap.worker.ts', import.meta.url), {
        type: 'module',
      });
      const slot: WorkerSlot = { worker, busy: false, activeJobId: null };

      worker.onmessage = (event: MessageEvent<TextureRemapWorkerResponse>) => {
        const { id, buffer } = event.data;
        const pending = pendingById.get(id);
        pendingById.delete(id);
        slot.busy = false;
        slot.activeJobId = null;

        if (pending) {
          pending.resolve(new Uint8ClampedArray(buffer));
        }
        drainQueue();
      };

      worker.onerror = () => {
        // Retire broken worker slot and complete remaining queued work synchronously
        const idx = slots.indexOf(slot);
        if (idx !== -1) slots.splice(idx, 1);
        try {
          worker.terminate();
        } catch {
          // Ignore termination errors
        }
        if (slot.activeJobId !== null) {
          const active = pendingById.get(slot.activeJobId);
          pendingById.delete(slot.activeJobId);
          slot.activeJobId = null;
          if (active) {
            const blank = new Uint8ClampedArray(new ArrayBuffer(active.width * active.height * 4));
            active.resolve(blank);
          }
        }
        if (slots.length === 0) {
          while (queued.length > 0) {
            const item = queued.shift()!;
            item.resolve(runSyncFallback(item.job));
          }
        } else {
          drainQueue();
        }
      };

      slots.push(slot);
    } catch {
      // Worker creation failed (e.g., restricted environment) — stop spawning and fall back cleanly
      break;
    }
  }

  return {
    remap(job: TextureRemapJob): Promise<Uint8ClampedArray<ArrayBuffer>> {
      if (disposed || slots.length === 0) {
        return Promise.resolve(runSyncFallback(job));
      }
      return new Promise<Uint8ClampedArray<ArrayBuffer>>((resolve) => {
        const freeSlot = slots.find((s) => !s.busy);
        if (freeSlot) {
          dispatchToSlot(freeSlot, job, resolve);
        } else {
          queued.push({ job, resolve });
        }
      });
    },
    dispose() {
      disposed = true;
      for (let i = 0; i < slots.length; i++) {
        try {
          slots[i].worker.terminate();
        } catch {
          // Ignore
        }
      }
      slots.length = 0;
      pendingById.clear();
      while (queued.length > 0) {
        const item = queued.shift()!;
        item.resolve(runSyncFallback(item.job));
      }
    },
  };
}
