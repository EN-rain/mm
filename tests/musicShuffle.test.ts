import test from 'node:test';
import assert from 'node:assert/strict';
import { BGM_PLAYLIST, createShuffledQueue } from '../src/scene/bedroomAudio';

test('BGM_PLAYLIST contains 10 distinct piano tracks', () => {
  assert.equal(BGM_PLAYLIST.length, 10);
  const ids = new Set(BGM_PLAYLIST.map((t) => t.id));
  const srcs = new Set(BGM_PLAYLIST.map((t) => t.src));
  assert.equal(ids.size, 10);
  assert.equal(srcs.size, 10);
});

test('createShuffledQueue excludes current track and contains all remaining indices once', () => {
  for (let current = 0; current < 10; current++) {
    const queue = createShuffledQueue(10, current);
    assert.equal(queue.length, 9);
    assert.equal(queue.includes(current), false);
    assert.equal(new Set(queue).size, 9);
  }
});

test('createShuffledQueue covers full playlist when no track is excluded', () => {
  const queue = createShuffledQueue(10);
  assert.equal(queue.length, 10);
  assert.equal(new Set(queue).size, 10);
});
