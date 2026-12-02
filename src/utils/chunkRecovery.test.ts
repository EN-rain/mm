import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendImportRetryParam,
  extractSameOriginModuleUrl,
  isRecoverableChunkOrHookError,
  retryDynamicImport,
  shouldAttemptChunkMismatchReload,
} from './chunkRecovery';

test('detects Vite duplicate-React hook mismatch and stale dynamic import errors', () => {
  assert.equal(
    isRecoverableChunkOrHookError(
      new TypeError("Cannot read properties of null (reading 'useRef')"),
    ),
    true,
  );
  assert.equal(
    isRecoverableChunkOrHookError(new Error('Invalid hook call. Hooks can only be called...')),
    true,
  );
  assert.equal(
    isRecoverableChunkOrHookError(
      new TypeError('Failed to fetch dynamically imported module: https://example.com/app.js'),
    ),
    true,
  );
  assert.equal(isRecoverableChunkOrHookError(new Error('504 (Outdated Optimize Dep)')), true);
  assert.equal(isRecoverableChunkOrHookError(new Error('Unrelated WebGL context failure')), false);
});

test('cooldown prevents infinite reload loops when error persists', () => {
  const hookErr = new TypeError("Cannot read properties of null (reading 'useRef')");
  assert.equal(shouldAttemptChunkMismatchReload(hookErr, null, 20_000), true);
  assert.equal(shouldAttemptChunkMismatchReload(hookErr, 15_000, 20_000), false);
  assert.equal(shouldAttemptChunkMismatchReload(hookErr, 9_000, 20_000), true);
  assert.equal(shouldAttemptChunkMismatchReload(new Error('Random bug'), null, 20_000), false);
});

test('extractSameOriginModuleUrl validates origin and appendImportRetryParam sets import_retry', () => {
  const sameOriginErr = new TypeError(
    'Failed to fetch dynamically imported module: https://app.example.com/src/components/BedroomCanvas.tsx',
  );
  assert.equal(
    extractSameOriginModuleUrl(sameOriginErr, 'https://app.example.com'),
    'https://app.example.com/src/components/BedroomCanvas.tsx',
  );
  assert.equal(extractSameOriginModuleUrl(sameOriginErr, 'https://evil.example.com'), null);
  assert.equal(
    appendImportRetryParam('https://app.example.com/src/components/BedroomCanvas.tsx', 2),
    'https://app.example.com/src/components/BedroomCanvas.tsx?import_retry=2',
  );
});

test('retryDynamicImport recovers from transient module fetch failures with backoff and retry URL', async () => {
  const delays: number[] = [];
  let calls = 0;
  const result = await retryDynamicImport(
    async () => {
      calls += 1;
      if (calls < 3) {
        throw new TypeError('Failed to fetch dynamically imported module: /src/components/BedroomCanvas.tsx');
      }
      return { ok: true };
    },
    {
      maxRetries: 3,
      baseDelayMs: 100,
      wait: async (ms) => {
        delays.push(ms);
      },
    },
  );
  assert.deepEqual(result, { ok: true });
  assert.equal(calls, 3);
  assert.deepEqual(delays, [100, 200]);

  const origWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { location: { origin: 'https://app.example.com' } };
  try {
    const retriedUrls: string[] = [];
    const urlRes = await retryDynamicImport(
      async () => {
        throw new TypeError(
          'Failed to fetch dynamically imported module: https://app.example.com/src/components/BedroomCanvas.tsx',
        );
      },
      {
        maxRetries: 2,
        baseDelayMs: 10,
        wait: async () => {},
        importUrl: async (url) => {
          retriedUrls.push(url);
          return { recovered: true };
        },
      },
    );
    assert.deepEqual(urlRes, { recovered: true });
    assert.deepEqual(retriedUrls, [
      'https://app.example.com/src/components/BedroomCanvas.tsx?import_retry=1',
    ]);
  } finally {
    if (origWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = origWindow;
    }
  }
});

test('retryDynamicImport does not retry non-recoverable syntax/reference errors and stops after maxRetries', async () => {
  let syntaxCalls = 0;
  await assert.rejects(
    retryDynamicImport(
      async () => {
        syntaxCalls += 1;
        throw new SyntaxError('Unexpected token');
      },
      { maxRetries: 3, baseDelayMs: 10, wait: async () => {} },
    ),
    SyntaxError,
  );
  assert.equal(syntaxCalls, 1);

  let exhaustedCalls = 0;
  await assert.rejects(
    retryDynamicImport(
      async () => {
        exhaustedCalls += 1;
        throw new TypeError('Failed to fetch dynamically imported module: /src/components/BedroomCanvas.tsx');
      },
      { maxRetries: 2, baseDelayMs: 10, wait: async () => {} },
    ),
    TypeError,
  );
  assert.equal(exhaustedCalls, 3);
});
