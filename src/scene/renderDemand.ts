export interface RenderDemandInput {
  camMode: 'default' | 'bookOpen' | 'works' | 'explore';
  isCameraFlying: boolean;
  isPhoneActive: boolean;
  isExploreActive: boolean;
  isBookAnimating: boolean;
  hasMonitorOverlayRect: boolean;
  worksSettledFrames: number;
  sceneDirty: boolean;
  isSoftwareGl?: boolean;
  isMonitorBooting?: boolean;
  isParallaxSettled?: boolean;
  idleSettledFrames?: number;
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
 * and on CPU-only software WebGL selects responsive (0ms delay) vs low-CPU idle pacing without
 * reducing visual quality on any rendered frame.
 */
export function computeSceneRenderPlan(input: RenderDemandInput): RenderDemandDecision {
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

  // On CPU-only software WebGL (SwiftShader/llvmpipe), stay at full speed during all active motion
  // (flying, exploring, parallax, book flips, phone, booting), pause 3D while reading the static
  // close-up About book, and pace ambient dust/steam gently when completely idle in default view.
  if (input.isSoftwareGl) {
    const isInteractive =
      input.isCameraFlying ||
      input.isPhoneActive ||
      input.isExploreActive ||
      input.isBookAnimating ||
      Boolean(input.isMonitorBooting) ||
      input.sceneDirty ||
      input.isParallaxSettled === false;

    if (isInteractive) {
      return {
        shouldRender3D: true,
        nextWorksSettledFrames: 0,
        nextIdleSettledFrames: 0,
        softwarePaceMs: 0,
      };
    }

    const prevIdle = input.idleSettledFrames ?? 0;
    if (input.camMode === 'bookOpen') {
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
        softwarePaceMs: 120,
      };
    }

    // Settled default overview on CPU-only: keep subtle ambient dust/steam alive at ~5.5 FPS
    return {
      shouldRender3D: true,
      nextWorksSettledFrames: 0,
      nextIdleSettledFrames: prevIdle + 1,
      softwarePaceMs: 180,
    };
  }

  return {
    shouldRender3D: true,
    nextWorksSettledFrames: 0,
    nextIdleSettledFrames: 0,
    softwarePaceMs: 0,
  };
}
