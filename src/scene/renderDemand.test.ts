import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSceneRenderPlan } from './renderDemand';

test('computeSceneRenderPlan pauses redundant 3D draws during stationary intro reveal', () => {
  const plan = computeSceneRenderPlan({
    camMode: 'default',
    isCameraFlying: false,
    isPhoneActive: false,
    isExploreActive: false,
    isBookAnimating: false,
    hasMonitorOverlayRect: false,
    worksSettledFrames: 0,
    sceneDirty: true,
    isIntroRevealing: true,
    isSoftwareGl: false,
  });
  assert.equal(plan.shouldRender3D, false);
});

test('computeSceneRenderPlan immediately renders 3D if user navigates mid-reveal', () => {
  const plan = computeSceneRenderPlan({
    camMode: 'works',
    isCameraFlying: true,
    isPhoneActive: false,
    isExploreActive: false,
    isBookAnimating: false,
    hasMonitorOverlayRect: false,
    worksSettledFrames: 0,
    sceneDirty: true,
    isIntroRevealing: true,
    isSoftwareGl: false,
  });
  assert.equal(plan.shouldRender3D, true);
});

test('computeSceneRenderPlan pauses redundant 3D renders in settled bookOpen even while monitor boots behind it', () => {
  const plan = computeSceneRenderPlan({
    camMode: 'bookOpen',
    isCameraFlying: false,
    isPhoneActive: false,
    isExploreActive: false,
    isBookAnimating: false,
    hasMonitorOverlayRect: false,
    worksSettledFrames: 0,
    sceneDirty: false,
    isMonitorBooting: true,
    isParallaxSettled: true,
    idleSettledFrames: 1,
    isSoftwareGl: false,
  });
  assert.equal(plan.shouldRender3D, false);
});

test('computeSceneRenderPlan settles idle software-WebGL default view on demand after one settled frame', () => {
  const settlePass = computeSceneRenderPlan({
    camMode: 'default',
    isCameraFlying: false,
    isPhoneActive: false,
    isExploreActive: false,
    isBookAnimating: false,
    hasMonitorOverlayRect: false,
    worksSettledFrames: 0,
    sceneDirty: false,
    isParallaxSettled: true,
    idleSettledFrames: 0,
    isSoftwareGl: true,
  });
  assert.equal(settlePass.shouldRender3D, true);
  assert.equal(settlePass.nextIdleSettledFrames, 1);

  const idlePass = computeSceneRenderPlan({
    camMode: 'default',
    isCameraFlying: false,
    isPhoneActive: false,
    isExploreActive: false,
    isBookAnimating: false,
    hasMonitorOverlayRect: false,
    worksSettledFrames: 0,
    sceneDirty: false,
    isParallaxSettled: true,
    idleSettledFrames: 1,
    isSoftwareGl: true,
  });
  assert.equal(idlePass.shouldRender3D, false);
});

