const CHUNK_RELOAD_STORAGE_KEY = 'portfolio_chunk_reload_at_ms';
const CHUNK_RELOAD_COOLDOWN_MS = 10_000;

const RECOVERABLE_CHUNK_OR_HOOK_ERROR_PATTERNS: readonly RegExp[] = [
  /cannot read properties of null \(reading ['"]use(?:Ref|State|Effect|LayoutEffect|Memo|Callback|Context|Reducer)['"]\)/i,
  /invalid hook call/i,
  /failed to fetch dynamically imported module/i,
  /importing a module script failed/i,
  /outdated optimize dep/i,
];

export function isRecoverableChunkOrHookError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? `${error.message}\n${error.stack ?? ''}`
      : typeof error === 'string'
        ? error
        : '';
  if (!message) return false;
  return RECOVERABLE_CHUNK_OR_HOOK_ERROR_PATTERNS.some((pattern) => pattern.test(message));
}

export function shouldAttemptChunkMismatchReload(
  error: unknown,
  lastAttemptAtMs: number | null,
  nowMs: number,
): boolean {
  if (!isRecoverableChunkOrHookError(error)) return false;
  if (lastAttemptAtMs !== null && Number.isFinite(lastAttemptAtMs)) {
    if (nowMs - lastAttemptAtMs < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
  }
  return true;
}

export function tryRecoverFromChunkMismatch(error: unknown): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.sessionStorage?.getItem(CHUNK_RELOAD_STORAGE_KEY);
    const parsed = raw ? Number(raw) : Number.NaN;
    const lastAttemptAtMs = Number.isFinite(parsed) ? parsed : null;
    const nowMs = Date.now();
    if (!shouldAttemptChunkMismatchReload(error, lastAttemptAtMs, nowMs)) {
      return false;
    }
    window.sessionStorage?.setItem(CHUNK_RELOAD_STORAGE_KEY, String(nowMs));
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

export function extractSameOriginModuleUrl(error: unknown, origin: string): string | null {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : '';
  if (!message) return null;

  const match = message.match(
    /(?:failed to fetch dynamically imported module|importing a module script failed)\s*:\s*([^\s'"]+)/i,
  );
  const rawUrl = match?.[1];
  if (!rawUrl) return null;

  try {
    const parsed = new URL(rawUrl, origin);
    if (parsed.origin !== origin) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

export function appendImportRetryParam(moduleUrl: string, attempt: number): string {
  try {
    const parsed = new URL(moduleUrl);
    parsed.searchParams.set('import_retry', String(attempt));
    return parsed.href;
  } catch {
    const sep = moduleUrl.includes('?') ? '&' : '?';
    return `${moduleUrl}${sep}import_retry=${attempt}`;
  }
}

export interface RetryDynamicImportOptions<T> {
  maxRetries?: number;
  baseDelayMs?: number;
  wait?: (ms: number) => Promise<void>;
  importUrl?: (url: string) => Promise<T>;
}

export async function retryDynamicImport<T>(
  importer: () => Promise<T>,
  options: RetryDynamicImportOptions<T> = {},
): Promise<T> {
  const {
    maxRetries = 2,
    baseDelayMs = 220,
    wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
    importUrl = (url: string) => import(/* @vite-ignore */ url) as Promise<T>,
  } = options;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      if (attempt > 0 && lastError) {
        const origin =
          typeof window !== 'undefined' && window.location?.origin
            ? window.location.origin
            : '';
        const moduleUrl = origin ? extractSameOriginModuleUrl(lastError, origin) : null;
        if (moduleUrl) {
          return await importUrl(appendImportRetryParam(moduleUrl, attempt));
        }
      }
      return await importer();
    } catch (err) {
      lastError = err;
      if (!isRecoverableChunkOrHookError(err) || attempt >= maxRetries) {
        throw err;
      }
      await wait(baseDelayMs * (attempt + 1));
    }
  }
  throw lastError;
}
