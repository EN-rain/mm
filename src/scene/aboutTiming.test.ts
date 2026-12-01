import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ABOUT_CAMERA_CLOSE_DUR_SEC,
  ABOUT_CAMERA_OPEN_DUR_SEC,
  BOOK_CLOSE_RATE_PER_SEC,
  BOOK_HUD_CAMERA_FLY_THRESHOLD,
  BOOK_HUD_OPEN_PROGRESS_THRESHOLD,
  BOOK_OPEN_RATE_PER_SEC,
  computeAboutHudReady,
  getBookCoverStepRate,
} from './aboutTiming';

test('About camera and book open/close timing constants stay coordinated', () => {
  const bookOpenDur = 1 / BOOK_OPEN_RATE_PER_SEC;
  const bookCloseDur = 1 / BOOK_CLOSE_RATE_PER_SEC;

  // Book finishes opening right around or just ahead of camera landing
  assert.ok(bookOpenDur <= ABOUT_CAMERA_OPEN_DUR_SEC);
  assert.ok(ABOUT_CAMERA_OPEN_DUR_SEC - bookOpenDur < 0.25);

  // Book closes briskly inside camera return fly
  assert.ok(bookCloseDur < ABOUT_CAMERA_CLOSE_DUR_SEC);
  assert.equal(getBookCoverStepRate(true), BOOK_OPEN_RATE_PER_SEC);
  assert.equal(getBookCoverStepRate(false), BOOK_CLOSE_RATE_PER_SEC);
});

test('computeAboutHudReady stays false outside bookOpen mode or when closed', () => {
  assert.equal(
    computeAboutHudReady({
      camMode: 'default',
      bookPage: 1,
      bookOpenProgress: 1,
      isCameraFlying: false,
      camFlyProgress: 1,
    }),
    false,
  );
  assert.equal(
    computeAboutHudReady({
      camMode: 'works',
      bookPage: 1,
      bookOpenProgress: 1,
      isCameraFlying: false,
      camFlyProgress: 1,
    }),
    false,
  );
  assert.equal(
    computeAboutHudReady({
      camMode: 'bookOpen',
      bookPage: 0,
      bookOpenProgress: 1,
      isCameraFlying: false,
      camFlyProgress: 1,
    }),
    false,
  );
});

test('computeAboutHudReady waits until cover and camera pass reveal thresholds', () => {
  // Early frame right after clicking About: stays hidden so bar does not pop in prematurely
  assert.equal(
    computeAboutHudReady({
      camMode: 'bookOpen',
      bookPage: 1,
      bookOpenProgress: 0.25,
      isCameraFlying: true,
      camFlyProgress: 0.2,
    }),
    false,
  );

  // Cover open threshold met but camera still early in flight
  assert.equal(
    computeAboutHudReady({
      camMode: 'bookOpen',
      bookPage: 1,
      bookOpenProgress: BOOK_HUD_OPEN_PROGRESS_THRESHOLD,
      isCameraFlying: true,
      camFlyProgress: BOOK_HUD_CAMERA_FLY_THRESHOLD - 0.05,
    }),
    false,
  );

  // Camera past threshold but cover still below threshold
  assert.equal(
    computeAboutHudReady({
      camMode: 'bookOpen',
      bookPage: 1,
      bookOpenProgress: BOOK_HUD_OPEN_PROGRESS_THRESHOLD - 0.05,
      isCameraFlying: true,
      camFlyProgress: BOOK_HUD_CAMERA_FLY_THRESHOLD,
    }),
    false,
  );

  // Synchronized reveal point (~0.58s into flight) -> HUD slides in smoothly
  assert.equal(
    computeAboutHudReady({
      camMode: 'bookOpen',
      bookPage: 1,
      bookOpenProgress: BOOK_HUD_OPEN_PROGRESS_THRESHOLD,
      isCameraFlying: true,
      camFlyProgress: BOOK_HUD_CAMERA_FLY_THRESHOLD,
    }),
    true,
  );

  // Settled open state -> remains visible even when camera fly object cleared
  assert.equal(
    computeAboutHudReady({
      camMode: 'bookOpen',
      bookPage: 3,
      bookOpenProgress: 1,
      isCameraFlying: false,
      camFlyProgress: 1,
    }),
    true,
  );
});
