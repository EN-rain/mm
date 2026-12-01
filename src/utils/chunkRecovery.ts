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
