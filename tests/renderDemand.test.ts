import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSceneRenderPlan } from '../src/scene/renderDemand';

test('renders 3D scene continuously in non-works modes', () => {
  for (const camMode of ['default', 'bookOpen', 'explore'] as const) {
    const plan = computeSceneRenderPlan({
      camMode,
      isCameraFlying: false,
      isPhoneActive: false,
      isExploreActive: camMode === 'explore',
      isBookAnimating: false,
      hasMonitorOverlayRect: false,
      worksSettledFrames: 2,
      sceneDirty: false,
    });
    assert.equal(plan.shouldRender3D, true);
    assert.equal(plan.nextWorksSettledFrames, 0);
  }
});

test('renders 1 settled frame in works mode then pauses idle 3D passes', () => {
  const firstFrame = computeSceneRenderPlan({
    camMode: 'works',
    isCameraFlying: false,
    isPhoneActive: false,
    isExploreActive: false,
    isBookAnimating: false,
    hasMonitorOverlayRect: true,
    worksSettledFrames: 0,
    sceneDirty: false,
  });
  assert.equal(firstFrame.shouldRender3D, true);
  assert.equal(firstFrame.nextWorksSettledFrames, 1);

  const idleFrame = computeSceneRenderPlan({
    camMode: 'works',
    isCameraFlying: false,
    isPhoneActive: false,
    isExploreActive: false,
    isBookAnimating: false,
    hasMonitorOverlayRect: true,
    worksSettledFrames: firstFrame.nextWorksSettledFrames,
    sceneDirty: false,
  });
  assert.equal(idleFrame.shouldRender3D, false);
});

test('wakes 3D rendering immediately in works mode when dirty or animating', () => {
  const dirtyWake = computeSceneRenderPlan({
    camMode: 'works',
    isCameraFlying: false,
    isPhoneActive: false,
    isExploreActive: false,
    isBookAnimating: false,
    hasMonitorOverlayRect: true,
    worksSettledFrames: 1,
    sceneDirty: true,
  });
  assert.equal(dirtyWake.shouldRender3D, true);

  const phoneWake = computeSceneRenderPlan({
    camMode: 'works',
    isCameraFlying: false,
    isPhoneActive: true,
    isExploreActive: false,
    isBookAnimating: false,
    hasMonitorOverlayRect: true,
    worksSettledFrames: 1,
    sceneDirty: false,
  });
  assert.equal(phoneWake.shouldRender3D, true);
  assert.equal(phoneWake.nextWorksSettledFrames, 0);
});

test('software WebGL runs with 0ms pacing during interaction and pauses idle bookOpen', () => {
  const flying = computeSceneRenderPlan({
    camMode: 'default',
    isCameraFlying: true,
    isPhoneActive: false,
    isExploreActive: false,
    isBookAnimating: false,
    hasMonitorOverlayRect: false,
    worksSettledFrames: 0,
    sceneDirty: false,
    isSoftwareGl: true,
    isParallaxSettled: true,
    idleSettledFrames: 0,
  });
  assert.equal(flying.shouldRender3D, true);
  assert.equal(flying.softwarePaceMs, 0);

  const bookFirst = computeSceneRenderPlan({
    camMode: 'bookOpen',
    isCameraFlying: false,
    isPhoneActive: false,
    isExploreActive: false,
    isBookAnimating: false,
    hasMonitorOverlayRect: false,
    worksSettledFrames: 0,
    sceneDirty: false,
    isSoftwareGl: true,
    isParallaxSettled: true,
    idleSettledFrames: 0,
  });
  assert.equal(bookFirst.shouldRender3D, true);
  assert.equal(bookFirst.nextIdleSettledFrames, 1);

  const bookIdle = computeSceneRenderPlan({
    camMode: 'bookOpen',
    isCameraFlying: false,
    isPhoneActive: false,
    isExploreActive: false,
    isBookAnimating: false,
    hasMonitorOverlayRect: false,
    worksSettledFrames: 0,
    sceneDirty: false,
    isSoftwareGl: true,
    isParallaxSettled: true,
    idleSettledFrames: bookFirst.nextIdleSettledFrames,
  });
  assert.equal(bookIdle.shouldRender3D, false);

  const defaultIdle = computeSceneRenderPlan({
    camMode: 'default',
    isCameraFlying: false,
    isPhoneActive: false,
    isExploreActive: false,
    isBookAnimating: false,
    hasMonitorOverlayRect: false,
    worksSettledFrames: 0,
    sceneDirty: false,
    isSoftwareGl: true,
    isParallaxSettled: true,
    idleSettledFrames: 1,
  });
  assert.equal(defaultIdle.shouldRender3D, false);
  assert.ok(defaultIdle.softwarePaceMs >= 150);
});

test('pauses 3D rendering completely while occluded by fullscreen mobile project overlay', () => {
  const occluded = computeSceneRenderPlan({
    camMode: 'works',
    isCameraFlying: false,
    isPhoneActive: false,
    isExploreActive: false,
    isBookAnimating: false,
    hasMonitorOverlayRect: false,
    worksSettledFrames: 0,
    sceneDirty: true,
    isOccluded: true,
  });
  assert.equal(occluded.shouldRender3D, false);

  const restored = computeSceneRenderPlan({
    camMode: 'works',
    isCameraFlying: false,
    isPhoneActive: false,
    isExploreActive: false,
    isBookAnimating: false,
    hasMonitorOverlayRect: false,
    worksSettledFrames: 0,
    sceneDirty: true,
    isOccluded: false,
  });
  assert.equal(restored.shouldRender3D, true);
});

test('hardware GPU pauses settled bookOpen after 1 frame and wakes instantaneously on input', () => {
  const settleFrame = computeSceneRenderPlan({
    camMode: 'bookOpen',
    isCameraFlying: false,
    isPhoneActive: false,
    isExploreActive: false,
    isBookAnimating: false,
    hasMonitorOverlayRect: false,
    worksSettledFrames: 0,
    sceneDirty: false,
    isSoftwareGl: false,
    isParallaxSettled: true,
    idleSettledFrames: 0,
  });
  assert.equal(settleFrame.shouldRender3D, true);
  assert.equal(settleFrame.nextIdleSettledFrames, 1);

  const sleepingFrame = computeSceneRenderPlan({
    camMode: 'bookOpen',
    isCameraFlying: false,
    isPhoneActive: false,
    isExploreActive: false,
    isBookAnimating: false,
    hasMonitorOverlayRect: false,
    worksSettledFrames: 0,
    sceneDirty: false,
    isSoftwareGl: false,
    isParallaxSettled: true,
    idleSettledFrames: settleFrame.nextIdleSettledFrames,
  });
  assert.equal(sleepingFrame.shouldRender3D, false);

  const wokenByPointer = computeSceneRenderPlan({
    camMode: 'bookOpen',
    isCameraFlying: false,
    isPhoneActive: false,
    isExploreActive: false,
    isBookAnimating: false,
    hasMonitorOverlayRect: false,
    worksSettledFrames: 0,
    sceneDirty: false,
    isSoftwareGl: false,
    isParallaxSettled: false,
    idleSettledFrames: 1,
  });
  assert.equal(wokenByPointer.shouldRender3D, true);
});


