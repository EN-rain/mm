export interface RenderDemandInput {
  camMode: 'default' | 'bookOpen' | 'works' | 'explore';
  isCameraFlying: boolean;
  isPhoneActive: boolean;
  isExploreActive: boolean;
  isBookAnimating: boolean;
  hasMonitorOverlayRect: boolean;
  worksSettledFrames: number;
  sceneDirty: boolean;
  isOccluded?: boolean;
  isSoftwareGl?: boolean;
  isMonitorBooting?: boolean;
  isParallaxSettled?: boolean;
  idleSettledFrames?: number;
  isIntroRevealing?: boolean;
}

export interface RenderDemandDecision {
  shouldRender3D: boolean;
  nextWorksSettledFrames: number;
  nextIdleSettledFrames: number;
  /** Suggested software-WebGL pacing delay in ms after frame completion (0 = full responsiveness). */
  softwarePaceMs: number;
}

/**
 * Determines whether the full multi-pass WebGL 3D scene needs to be rendered on the current frame,
 * pausing invisible off-screen GPU work (fullscreen overlays, settled static About diary, active intro reveal)
 * and pacing CPU-only software WebGL without reducing visual quality on any rendered frame.
 */
export function computeSceneRenderPlan(input: RenderDemandInput): RenderDemandDecision {
  // While the 1.85s WebGL2 intro reveal parts the sakura curtains and zooms the frozen first frame,
  // skip redundant 8-pass 3D re-renders so the reveal shader gets 100% of GPU and compositor headroom.
  if (
    input.isIntroRevealing &&
    !input.isCameraFlying &&
    !input.isPhoneActive &&
    !input.isExploreActive &&
    !input.isBookAnimating
  ) {
    return {
      shouldRender3D: false,
      nextWorksSettledFrames: input.worksSettledFrames,
      nextIdleSettledFrames: input.idleSettledFrames ?? 0,
      softwarePaceMs: 32,
    };
  }

  // Fullscreen opaque overlay (e.g. mobile project page / playable game) completely covers the 3D canvas
  if (input.isOccluded) {
    return {
      shouldRender3D: false,
      nextWorksSettledFrames: input.worksSettledFrames,
      nextIdleSettledFrames: input.idleSettledFrames ?? 0,
      softwarePaceMs: 120,
    };
  }

  const isWorksSettledOverlay =
    input.camMode === 'works' &&
    !input.isCameraFlying &&
    !input.isPhoneActive &&
    !input.isExploreActive &&
    !input.isBookAnimating &&
    input.hasMonitorOverlayRect;

  if (isWorksSettledOverlay) {
    if (input.sceneDirty || input.worksSettledFrames < 1) {
      return {
        shouldRender3D: true,
        nextWorksSettledFrames: 1,
        nextIdleSettledFrames: 0,
        softwarePaceMs: 0,
      };
    }

    return {
      shouldRender3D: false,
      nextWorksSettledFrames: input.worksSettledFrames,
      nextIdleSettledFrames: 0,
      softwarePaceMs: 120,
    };
  }

  const isInteractive =
    input.isCameraFlying ||
    input.isPhoneActive ||
    input.isExploreActive ||
    input.isBookAnimating ||
    input.sceneDirty ||
    input.isParallaxSettled === false;

  // In close-up About diary mode (both hardware GPU & software WebGL), once the camera and parallax
  // have completely settled on the static open pages, pause redundant 8-pass re-renders until the
  // user moves the pointer, taps, turns a page, or exits.
  if (input.camMode === 'bookOpen' && !isInteractive && input.isParallaxSettled === true) {
    const prevIdle = input.idleSettledFrames ?? 0;
    if (prevIdle < 1) {
      return {
        shouldRender3D: true,
        nextWorksSettledFrames: 0,
        nextIdleSettledFrames: 1,
        softwarePaceMs: input.isSoftwareGl ? 120 : 0,
      };
    }
    return {
      shouldRender3D: false,
      nextWorksSettledFrames: 0,
      nextIdleSettledFrames: prevIdle,
      softwarePaceMs: input.isSoftwareGl ? 120 : 0,
    };
  }

  // On CPU-only software WebGL (SwiftShader/llvmpipe), stay at full speed during all active motion,
  // render 1 clean settled frame once parallax/camera stops, and sleep on demand until the next interaction.
  if (input.isSoftwareGl) {
    if (isInteractive) {
      return {
        shouldRender3D: true,
        nextWorksSettledFrames: 0,
        nextIdleSettledFrames: 0,
        softwarePaceMs: 0,
      };
    }

    const prevIdle = input.idleSettledFrames ?? 0;
    if (prevIdle < 1) {
      return {
        shouldRender3D: true,
        nextWorksSettledFrames: 0,
        nextIdleSettledFrames: 1,
        softwarePaceMs: 120,
      };
    }
    return {
      shouldRender3D: false,
      nextWorksSettledFrames: 0,
      nextIdleSettledFrames: prevIdle,
      softwarePaceMs: 200,
    };
  }

  return {
    shouldRender3D: true,
    nextWorksSettledFrames: 0,
    nextIdleSettledFrames: 0,
    softwarePaceMs: 0,
  };
}
