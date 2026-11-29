import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  DESKTOP_BASE_FOV,
  DESKTOP_PHONE_ZOOM_FOV,
  MOBILE_BOOK_LEFT_PAGE_OFFSET_X,
  MOBILE_BOOK_LEFT_PAGE_OFFSET_Z,
  isMobileCameraViewport,
  isMobilePhoneLandscape,
  getBaseCameraFov,
  computeAdaptedCameraPose,
  computePhoneMobileFraming,
} from '../src/scene/mobileCamera';

test('desktop viewports return exact untouched camera FOV, poses, and phone framing', () => {
  const desktopSizes: Array<[number, number]> = [
    [1280, 720],
    [1440, 900],
    [1920, 1080],
    [1024, 768],
  ];

  const defaultPos = new THREE.Vector3(1.06, 0.85, 0.47);
  const defaultTarget = new THREE.Vector3(1.06, 0.39, -0.03);
  const bookPos = new THREE.Vector3(0.985, 0.6, -0.019);
  const bookTarget = new THREE.Vector3(0.985, 0.386, -0.027);
  const worksPos = new THREE.Vector3(-1.75, 1.08, -0.2);
  const worksTarget = new THREE.Vector3(-2.17, 1.01, -0.17);

  for (const [w, h] of desktopSizes) {
    assert.equal(isMobileCameraViewport(w, h), false, `expected desktop for ${w}x${h}`);
    assert.equal(getBaseCameraFov(w, h), DESKTOP_BASE_FOV);

    const def = computeAdaptedCameraPose('default', defaultPos, defaultTarget, w, h, DESKTOP_BASE_FOV);
    assert.equal(def.pos.distanceTo(defaultPos), 0);
    assert.equal(def.target.distanceTo(defaultTarget), 0);

    const book = computeAdaptedCameraPose('bookOpen', bookPos, bookTarget, w, h, DESKTOP_BASE_FOV);
    assert.equal(book.pos.distanceTo(bookPos), 0);
    assert.equal(book.target.distanceTo(bookTarget), 0);

    const works = computeAdaptedCameraPose('works', worksPos, worksTarget, w, h, DESKTOP_BASE_FOV);
    assert.equal(works.pos.distanceTo(worksPos), 0);
    assert.equal(works.target.distanceTo(worksTarget), 0);

    const phone = computePhoneMobileFraming(w, h);
    assert.deepEqual(phone, {
      zoomedFov: DESKTOP_PHONE_ZOOM_FOV,
      zOffset: 0,
      yOffset: 0,
    });
  }
});

test('portrait mobile viewports zoom onto single left book page, apps cluster, and fit phone horizontally', () => {
  const w = 390;
  const h = 844;
  const aspect = w / h;

  assert.equal(isMobileCameraViewport(w, h), true);

  const fov = getBaseCameraFov(w, h);
  assert.ok(fov > DESKTOP_BASE_FOV && fov <= 68, `unexpected mobile FOV: ${fov}`);

  const halfTanH = Math.tan(THREE.MathUtils.degToRad(fov * 0.5)) * aspect;

  const bookPos = new THREE.Vector3(0.985, 0.6, -0.019);
  const bookTarget = new THREE.Vector3(0.985, 0.386, -0.027);
  const adaptedBook = computeAdaptedCameraPose('bookOpen', bookPos, bookTarget, w, h, fov);
  assert.ok(
    Math.abs(adaptedBook.target.x - (bookTarget.x + MOBILE_BOOK_LEFT_PAGE_OFFSET_X)) < 1e-6,
    'expected mobile book target shifted onto left page X',
  );
  assert.ok(
    Math.abs(adaptedBook.target.z - (bookTarget.z + MOBILE_BOOK_LEFT_PAGE_OFFSET_Z)) < 1e-6,
    'expected mobile book target shifted onto left page Z',
  );
  const bookVisibleWidth = 2 * adaptedBook.pos.distanceTo(adaptedBook.target) * halfTanH;
  assert.ok(
    bookVisibleWidth >= 0.175 && bookVisibleWidth <= 0.28,
    `single-page mobile book visible width out of expected range: ${bookVisibleWidth}`,
  );

  const worksPos = new THREE.Vector3(-1.75, 1.08, -0.2);
  const worksTarget = new THREE.Vector3(-2.17, 1.01, -0.17);
  const adaptedWorks = computeAdaptedCameraPose('works', worksPos, worksTarget, w, h, fov);
  const worksVisibleWidth = 2 * adaptedWorks.pos.distanceTo(adaptedWorks.target) * halfTanH;
  assert.ok(
    worksVisibleWidth >= 0.21 && worksVisibleWidth <= 0.34,
    `mobile works apps visible width out of expected range: ${worksVisibleWidth}`,
  );

  const phone = computePhoneMobileFraming(w, h);
  assert.ok(phone.zOffset < -0.01, `expected phone pulled back on portrait mobile, got ${phone.zOffset}`);
  const phoneHalfTanH = Math.tan(THREE.MathUtils.degToRad(phone.zoomedFov * 0.5)) * aspect;
  const phoneVisibleWidth = 2 * (0.198 - phone.zOffset) * phoneHalfTanH;
  assert.ok(phoneVisibleWidth >= 0.095, `phone visible width too small: ${phoneVisibleWidth}`);
});

test('landscape mobile phones stay classified as mobile while desktop viewports stay desktop', () => {
  assert.equal(isMobileCameraViewport(844, 390), true);
  assert.equal(isMobileCameraViewport(932, 430), true);
  assert.equal(isMobileCameraViewport(667, 375), true);
  assert.equal(isMobileCameraViewport(1280, 720), false);
  assert.equal(isMobileCameraViewport(1024, 768), false);

  assert.equal(isMobilePhoneLandscape(844, 390, true), true);
  assert.equal(isMobilePhoneLandscape(932, 430, false), true);
  assert.equal(isMobilePhoneLandscape(390, 844, true), false);
  assert.equal(isMobilePhoneLandscape(1280, 720, false), false);
  assert.equal(isMobilePhoneLandscape(760, 600, false), false);
});
