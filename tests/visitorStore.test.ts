import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  VISITOR_KV_KEY,
  VISITOR_SEED,
  createVisitorStore,
  parseKvPipelineCount,
  resolveKvRestConfig,
} from '../api/_visitorStore.ts';

test('resolveKvRestConfig prefers KV_REST_API_* and falls back to UPSTASH_REDIS_REST_*', () => {
  const kv = resolveKvRestConfig({
    KV_REST_API_URL: '  "https://example-kv.upstash.io/"\n',
    KV_REST_API_TOKEN: ' token_kv_123 \n',
    UPSTASH_REDIS_REST_URL: 'https://other.upstash.io',
    UPSTASH_REDIS_REST_TOKEN: 'token_upstash_456',
  });
  assert.deepEqual(kv, {
    url: 'https://example-kv.upstash.io',
    token: 'token_kv_123',
    source: 'vercel_kv',
  });

  const upstash = resolveKvRestConfig({
    UPSTASH_REDIS_REST_URL: 'https://my-redis.upstash.io/custom/',
    UPSTASH_REDIS_REST_TOKEN: 'upstash_tok_789',
  });
  assert.deepEqual(upstash, {
    url: 'https://my-redis.upstash.io/custom',
    token: 'upstash_tok_789',
    source: 'upstash_redis',
  });
});

test('resolveKvRestConfig rejects non-HTTPS, embedded credentials, private hosts, and empty tokens', () => {
  assert.equal(resolveKvRestConfig({}), null);
  assert.equal(
    resolveKvRestConfig({
      KV_REST_API_URL: 'http://example-kv.upstash.io',
      KV_REST_API_TOKEN: 'tok',
    }),
    null,
  );
  assert.equal(
    resolveKvRestConfig({
      KV_REST_API_URL: 'https://user:pass@example-kv.upstash.io',
      KV_REST_API_TOKEN: 'tok',
    }),
    null,
  );
  assert.equal(
    resolveKvRestConfig({
      KV_REST_API_URL: 'https://127.0.0.1:8080',
      KV_REST_API_TOKEN: 'tok',
    }),
    null,
  );
  assert.equal(
    resolveKvRestConfig({
      KV_REST_API_URL: 'https://169.254.169.254',
      KV_REST_API_TOKEN: 'tok',
    }),
    null,
  );
  assert.equal(
    resolveKvRestConfig({
      KV_REST_API_URL: 'https://localhost:3000',
      KV_REST_API_TOKEN: 'tok',
    }),
    null,
  );
  assert.equal(
    resolveKvRestConfig({
      KV_REST_API_URL: 'https://example-kv.upstash.io',
      KV_REST_API_TOKEN: '   ',
    }),
    null,
  );
});

test('parseKvPipelineCount parses valid pipeline results and rejects malformed ones', () => {
  assert.equal(parseKvPipelineCount([{ result: 'OK' }, { result: 2546 }]), 2546);
  assert.equal(parseKvPipelineCount([{ result: null }, { result: '2599' }]), 2599);
  assert.equal(parseKvPipelineCount([{ result: 'OK' }, { error: 'ERR syntax' }]), null);
  assert.equal(parseKvPipelineCount([{ result: 'OK' }]), null);
  assert.equal(parseKvPipelineCount({ result: 2546 }), null);
  assert.equal(parseKvPipelineCount([{ result: 'OK' }, { result: 'abc' }]), null);
});

test('createVisitorStore sends atomic SET NX + INCR/GET pipeline requests to Vercel KV REST', async () => {
  const requests: Array<{ url: string; auth: string | null; body: unknown }> = [];
  let simulatedRedisValue: number | null = null;

  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    const commands = JSON.parse(String(init?.body)) as string[][];
    requests.push({
      url,
      auth: headers.get('authorization'),
      body: commands,
    });

    const results: Array<{ result: unknown }> = [];
    for (const cmd of commands) {
      if (cmd[0] === 'SET' && cmd[3] === 'NX') {
        if (simulatedRedisValue === null) {
          simulatedRedisValue = Number.parseInt(cmd[2], 10);
          results.push({ result: 'OK' });
        } else {
          results.push({ result: null });
        }
      } else if (cmd[0] === 'GET') {
        results.push({ result: simulatedRedisValue === null ? null : String(simulatedRedisValue) });
      } else if (cmd[0] === 'INCR') {
        simulatedRedisValue = (simulatedRedisValue ?? 0) + 1;
        results.push({ result: simulatedRedisValue });
      }
    }

    return new Response(JSON.stringify(results), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  const tempFile = path.join(os.tmpdir(), `visitor-kv-test-${Date.now()}.json`);
  const store = createVisitorStore({
    fallbackFilePath: tempFile,
    env: {
      KV_REST_API_URL: 'https://valid-kv.upstash.io',
      KV_REST_API_TOKEN: 'secret-kv-token',
    },
    fetchImpl: mockFetch,
  });

  const firstGet = await store.getCount();
  assert.equal(firstGet, VISITOR_SEED + 1);
  assert.equal(requests[0].url, 'https://valid-kv.upstash.io/pipeline');
  assert.equal(requests[0].auth, 'Bearer secret-kv-token');
  assert.deepEqual(requests[0].body, [
    ['SET', VISITOR_KV_KEY, String(VISITOR_SEED), 'NX'],
    ['GET', VISITOR_KV_KEY],
  ]);

  const firstPost = await store.incrementCount();
  assert.equal(firstPost, VISITOR_SEED + 1);
  assert.deepEqual(requests[1].body, [
    ['SET', VISITOR_KV_KEY, String(VISITOR_SEED), 'NX'],
    ['INCR', VISITOR_KV_KEY],
  ]);

  // Simulating a brand-new server instance after redeploy against the same persisted KV state
  const postRedeployStore = createVisitorStore({
    fallbackFilePath: path.join(os.tmpdir(), `visitor-kv-redeploy-${Date.now()}.json`),
    env: {
      KV_REST_API_URL: 'https://valid-kv.upstash.io',
      KV_REST_API_TOKEN: 'secret-kv-token',
    },
    fetchImpl: mockFetch,
  });

  const secondPost = await postRedeployStore.incrementCount();
  assert.equal(secondPost, VISITOR_SEED + 2);

  const secondGet = await postRedeployStore.getCount();
  assert.equal(secondGet, VISITOR_SEED + 2);
});

test('createVisitorStore falls back cleanly to local file storage when KV is absent or errors', async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'visitor-fallback-'));
  const tempFile = path.join(tempDir, 'nested', 'visitors.json');

  try {
    const localStore = createVisitorStore({
      fallbackFilePath: tempFile,
      ensureDir: true,
      env: {},
    });

    assert.equal(await localStore.getCount(), VISITOR_SEED + 1);
    assert.equal(await localStore.incrementCount(), VISITOR_SEED + 1);
    assert.equal(await localStore.incrementCount(), VISITOR_SEED + 2);
    assert.equal(await localStore.getCount(), VISITOR_SEED + 2);

    // Simulate KV returning HTTP 500 -> preserves local fallback behavior without throwing
    const failingKvStore = createVisitorStore({
      fallbackFilePath: tempFile,
      env: {
        KV_REST_API_URL: 'https://valid-kv.upstash.io',
        KV_REST_API_TOKEN: 'secret-kv-token',
      },
      fetchImpl: (async () => new Response('upstream error', { status: 500 })) as typeof fetch,
    });

    assert.equal(await failingKvStore.getCount(), VISITOR_SEED + 2);
    assert.equal(await failingKvStore.incrementCount(), VISITOR_SEED + 3);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});
