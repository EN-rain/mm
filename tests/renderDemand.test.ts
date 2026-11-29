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
  assert.equal(defaultIdle.shouldRender3D, true);
  assert.ok(defaultIdle.softwarePaceMs >= 150);
});

