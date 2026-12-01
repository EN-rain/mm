import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isRecoverableChunkOrHookError,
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
