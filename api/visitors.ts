import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const VISITOR_SEED = 2545;
const VISITOR_FILE_PATH = path.join(os.tmpdir(), 'portfolio-visitors.json');

let visitorCountCache: number | null = null;
let visitorWriteQueue: Promise<void> = Promise.resolve();

async function loadVisitorCount(): Promise<number> {
  if (visitorCountCache !== null) return visitorCountCache;
  try {
    const raw = await fs.readFile(VISITOR_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as { count?: unknown };
    const count =
      typeof parsed?.count === 'number' &&
      Number.isFinite(parsed.count) &&
      parsed.count >= VISITOR_SEED
        ? Math.floor(parsed.count)
        : VISITOR_SEED;
    visitorCountCache = count;
    return count;
  } catch {
    visitorCountCache = VISITOR_SEED;
    return VISITOR_SEED;
  }
}

async function incrementVisitorCount(): Promise<number> {
  let nextCount = VISITOR_SEED + 1;
  visitorWriteQueue = visitorWriteQueue.then(async () => {
    const current = await loadVisitorCount();
    nextCount = current + 1;
    visitorCountCache = nextCount;
    try {
      await fs.writeFile(VISITOR_FILE_PATH, JSON.stringify({ count: nextCount }), 'utf8');
    } catch {
      // Keep updated in-memory count if temporary storage is unavailable
    }
  });
  await visitorWriteQueue;
  return nextCount;
}

function jsonNoStore(payload: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

export async function GET(): Promise<Response> {
  const count = await loadVisitorCount();
  return jsonNoStore({ count: Math.max(VISITOR_SEED + 1, count) });
}

export async function POST(): Promise<Response> {
  const count = await incrementVisitorCount();
  return jsonNoStore({ count });
}
