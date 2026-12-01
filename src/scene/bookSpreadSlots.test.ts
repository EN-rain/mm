import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getDesktopSpreadSlotIndices,
  getDesktopTurnSlotIndices,
  getMobileSpreadSlotIndex,
} from './bookSpreadSlots';

test('getDesktopSpreadSlotIndices maps initial spread to only flyleafLeft(0) and page1Right(1)', () => {
  assert.deepEqual(getDesktopSpreadSlotIndices(1, 5), { leftSlot: 0, rightSlot: 1 });
  assert.deepEqual(getDesktopSpreadSlotIndices(2, 5), { leftSlot: 2, rightSlot: 3 });
  assert.deepEqual(getDesktopSpreadSlotIndices(5, 5), { leftSlot: 8, rightSlot: 9 });
  assert.deepEqual(getDesktopSpreadSlotIndices(6, 5), { leftSlot: 10, rightSlot: null });
});

test('getDesktopTurnSlotIndices resolves forward and backward page turns accurately', () => {
  const firstNext = getDesktopTurnSlotIndices(1, 'next', 5);
  assert.deepEqual(firstNext, {
    pIdx: 0,
    nextStage: 2,
    turnFrontSlot: 1,
    turnBackSlot: 2,
    underlyingLeftSlot: 0,
    applySpreadAfter: true,
    spreadLeftSlot: 2,
    spreadRightSlot: 3,
  });

  const lastNext = getDesktopTurnSlotIndices(5, 'next', 5);
  assert.deepEqual(lastNext, {
    pIdx: 4,
    nextStage: 6,
    turnFrontSlot: 9,
    turnBackSlot: 10,
    underlyingLeftSlot: 8,
    applySpreadAfter: true,
    spreadLeftSlot: 10,
    spreadRightSlot: null,
  });

  assert.equal(getDesktopTurnSlotIndices(6, 'next', 5), null);
  assert.equal(getDesktopTurnSlotIndices(1, 'prev', 5), null);

  const prevToFirst = getDesktopTurnSlotIndices(2, 'prev', 5);
  assert.deepEqual(prevToFirst, {
    pIdx: 0,
    nextStage: 1,
    turnFrontSlot: 1,
    turnBackSlot: 2,
    underlyingLeftSlot: 0,
    applySpreadAfter: false,
    spreadLeftSlot: 0,
    spreadRightSlot: 1,
  });
});

test('getMobileSpreadSlotIndex clamps safely to mobile page count', () => {
  assert.equal(getMobileSpreadSlotIndex(1, 7), 0);
  assert.equal(getMobileSpreadSlotIndex(4, 7), 3);
  assert.equal(getMobileSpreadSlotIndex(99, 7), 6);
});
