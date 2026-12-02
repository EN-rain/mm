import os from 'node:os';
import path from 'node:path';
import { createVisitorStore } from './_visitorStore.ts';

const visitorStore = createVisitorStore({
  fallbackFilePath: path.join(os.tmpdir(), 'portfolio-visitors.json'),
});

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
  const count = await visitorStore.getCount();
  return jsonNoStore({ count });
}

export async function POST(): Promise<Response> {
  const count = await visitorStore.incrementCount();
  return jsonNoStore({ count });
}
