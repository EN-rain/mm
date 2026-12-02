import fs from 'node:fs/promises';
import path from 'node:path';

export const VISITOR_SEED = 2545;
export const VISITOR_KV_KEY = 'portfolio:visitors:count';

const DEFAULT_KV_TIMEOUT_MS = 4000;
const INVISIBLE_AND_SPACE_RE =
  /[\u0000-\u0020\u007f-\u00a0\u1680\u180e\u2000-\u200f\u2028-\u202f\u205f\u2060-\u206f\u3000\ufeff]+/g;

export interface KvRestConfig {
  url: string;
  token: string;
  source: 'vercel_kv' | 'upstash_redis';
}

export interface VisitorStoreOptions {
  fallbackFilePath: string;
  ensureDir?: boolean;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface VisitorStore {
  getCount(): Promise<number>;
  incrementCount(): Promise<number>;
}

function cleanEnvValue(raw: string | undefined): string {
  if (!raw) return '';
  return raw
    .replace(INVISIBLE_AND_SPACE_RE, '')
    .replace(/^(?:\\r|\\n)+|(?:\\r|\\n)+$/g, '')
    .replace(/^['"]+|['"]+$/g, '');
}

function isDisallowedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1'
  ) {
    return true;
  }

  // Block private, loopback, and link-local IPv4 ranges
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
  }

  // Block IPv6 unique-local (fc00::/7) and link-local (fe80::/10)
  if (/^(?:fc|fd|fe[89ab])[0-9a-f]*:/i.test(host)) {
    return true;
  }

  return false;
}

function validateRestUrl(rawUrl: string | undefined): string | null {
  const cleaned = cleanEnvValue(rawUrl);
  if (!cleaned) return null;

  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  if (isDisallowedHost(parsed.hostname)) return null;

  const basePath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${basePath}`;
}

export function resolveKvRestConfig(
  env: Record<string, string | undefined> = process.env,
): KvRestConfig | null {
  const candidates: Array<{
    urlKey: string;
    tokenKey: string;
    source: KvRestConfig['source'];
  }> = [
    { urlKey: 'KV_REST_API_URL', tokenKey: 'KV_REST_API_TOKEN', source: 'vercel_kv' },
    { urlKey: 'UPSTASH_REDIS_REST_URL', tokenKey: 'UPSTASH_REDIS_REST_TOKEN', source: 'upstash_redis' },
  ];

  for (const candidate of candidates) {
    const url = validateRestUrl(env[candidate.urlKey]);
    const token = cleanEnvValue(env[candidate.tokenKey]);
    if (url && token) {
      return { url, token, source: candidate.source };
    }
  }

  return null;
}

export function parseKvPipelineCount(payload: unknown): number | null {
  if (!Array.isArray(payload) || payload.length < 2) return null;
  const second = payload[1] as { result?: unknown; error?: unknown } | null | undefined;
  if (!second || typeof second !== 'object' || second.error) return null;

  const rawResult = second.result;
  let numeric: number;
  if (typeof rawResult === 'number') {
    numeric = rawResult;
  } else if (typeof rawResult === 'string' && /^\d+$/.test(rawResult.trim())) {
    numeric = Number.parseInt(rawResult.trim(), 10);
  } else {
    return null;
  }

  if (!Number.isFinite(numeric) || numeric < 0) return null;
  return Math.floor(numeric);
}

async function runKvPipeline(
  config: KvRestConfig,
  commands: ReadonlyArray<ReadonlyArray<string>>,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<number | null> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(`${config.url}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(commands),
      signal: controller.signal,
    });

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return null;
    }

    const data: unknown = await response.json();
    return parseKvPipelineCount(data);
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

export function createVisitorStore(options: VisitorStoreOptions): VisitorStore {
  const {
    fallbackFilePath,
    ensureDir = false,
    env,
    fetchImpl = fetch,
    timeoutMs = DEFAULT_KV_TIMEOUT_MS,
  } = options;

  let memoryCache: number | null = null;
  let fileQueue: Promise<void> = Promise.resolve();

  async function readFallbackCount(): Promise<number> {
    if (memoryCache !== null) return memoryCache;
    try {
      const raw = await fs.readFile(fallbackFilePath, 'utf8');
      const parsed = JSON.parse(raw) as { count?: unknown };
      const count =
        typeof parsed?.count === 'number' &&
        Number.isFinite(parsed.count) &&
        parsed.count >= VISITOR_SEED
          ? Math.floor(parsed.count)
          : VISITOR_SEED;
      memoryCache = count;
      return count;
    } catch {
      memoryCache = VISITOR_SEED;
      return VISITOR_SEED;
    }
  }

  async function writeFallbackCount(nextCount: number): Promise<void> {
    memoryCache = nextCount;
    try {
      if (ensureDir) {
        await fs.mkdir(path.dirname(fallbackFilePath), { recursive: true });
      }
      await fs.writeFile(fallbackFilePath, JSON.stringify({ count: nextCount }), 'utf8');
    } catch {
      // Keep updated in-memory count even if local/tmp disk is read-only
    }
  }

  async function getCount(): Promise<number> {
    const kvConfig = resolveKvRestConfig(env ?? process.env);
    if (kvConfig) {
      const kvCount = await runKvPipeline(
        kvConfig,
        [
          ['SET', VISITOR_KV_KEY, String(VISITOR_SEED), 'NX'],
          ['GET', VISITOR_KV_KEY],
        ],
        fetchImpl,
        timeoutMs,
      );
      if (kvCount !== null) {
        const normalized = Math.max(VISITOR_SEED + 1, kvCount);
        memoryCache = Math.max(memoryCache ?? VISITOR_SEED, normalized);
        return normalized;
      }
    }

    const localCount = await readFallbackCount();
    return Math.max(VISITOR_SEED + 1, localCount);
  }

  async function incrementCount(): Promise<number> {
    const kvConfig = resolveKvRestConfig(env ?? process.env);
    if (kvConfig) {
      const kvCount = await runKvPipeline(
        kvConfig,
        [
          ['SET', VISITOR_KV_KEY, String(VISITOR_SEED), 'NX'],
          ['INCR', VISITOR_KV_KEY],
        ],
        fetchImpl,
        timeoutMs,
      );
      if (kvCount !== null) {
        const normalized = Math.max(VISITOR_SEED + 1, kvCount);
        memoryCache = Math.max(memoryCache ?? VISITOR_SEED, normalized);
        return normalized;
      }
    }

    let nextCount = VISITOR_SEED + 1;
    fileQueue = fileQueue.then(async () => {
      const current = await readFallbackCount();
      nextCount = Math.max(VISITOR_SEED + 1, current + 1);
      await writeFallbackCount(nextCount);
    });
    await fileQueue;
    return nextCount;
  }

  return { getCount, incrementCount };
}
