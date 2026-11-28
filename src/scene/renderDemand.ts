export interface RenderDemandInput {
  camMode: 'default' | 'bookOpen' | 'works' | 'explore';
  isCameraFlying: boolean;
  isPhoneActive: boolean;
  isExploreActive: boolean;
  isBookAnimating: boolean;
  hasMonitorOverlayRect: boolean;
  worksSettledFrames: number;
  sceneDirty: boolean;
}

export interface RenderDemandDecision {
  shouldRender3D: boolean;
  nextWorksSettledFrames: number;
}

/**
 * Determines whether the full multi-pass WebGL 3D scene needs to be rendered on the current frame.
 * When the user has landed in Works mode with the opaque HTML DesktopMonitorOverlay covering the screen
 * and no 3D camera, phone, book, or explore animation is running, one settled frame suffices until
 * state/viewport changes — freeing 100% of GPU/CPU budget for interactive desktop apps without any visual change.
 */
export function computeSceneRenderPlan(input: RenderDemandInput): RenderDemandDecision {
  const isWorksSettledOverlay =
    input.camMode === 'works' &&
    !input.isCameraFlying &&
    !input.isPhoneActive &&
    !input.isExploreActive &&
    !input.isBookAnimating &&
    input.hasMonitorOverlayRect;

  if (!isWorksSettledOverlay) {
    return {
      shouldRender3D: true,
      nextWorksSettledFrames: 0,
    };
  }

  if (input.sceneDirty || input.worksSettledFrames < 1) {
    return {
      shouldRender3D: true,
      nextWorksSettledFrames: 1,
    };
  }

  return {
    shouldRender3D: false,
    nextWorksSettledFrames: input.worksSettledFrames,
  };
}
