import * as THREE from 'three';

export type AdaptedCameraMode = 'default' | 'bookOpen' | 'works';

export interface AdaptedCameraPose {
  pos: THREE.Vector3;
  target: THREE.Vector3;
}

export interface PhoneMobileFraming {
  zoomedFov: number;
  zOffset: number;
  yOffset: number;
}

export const DESKTOP_BASE_FOV = 53;
export const DESKTOP_PHONE_ZOOM_FOV = 43;

/**
 * Returns true strictly for portrait or narrow mobile/tablet viewports.
 * Standard desktop/landscape viewports (> 768px wide and aspect >= 1.0) always
 * return false so desktop camera behavior stays 100% untouched.
 */
export function isMobileCameraViewport(width: number, height: number): boolean {
  if (width <= 0 || height <= 0) return false;
  const aspect = width / height;
  return aspect < 1.0 || width <= 768;
}

/**
 * Computes the base vertical FOV for the scene camera.
 * Desktop viewports always receive the exact original 53-degree FOV.
 * Portrait/narrow viewports smoothly widen vertical FOV (up to 66 degrees)
 * so the 3D bedroom stays spacious without fisheye distortion.
 */
export function getBaseCameraFov(width: number, height: number): number {
  if (!isMobileCameraViewport(width, height)) {
    return DESKTOP_BASE_FOV;
  }
  const aspect = width / height;
  const t = THREE.MathUtils.clamp((1.2 - aspect) / (1.2 - 0.45), 0, 1);
  return DESKTOP_BASE_FOV + t * 13;
}

/**
 * Adapts a desktop camera pose (position & lookAt target) so the full horizontal
 * subject fits inside narrow/portrait mobile viewports without clipping.
 * Desktop viewports receive exact untouched clones of desktopPos & desktopTarget.
 */
export function computeAdaptedCameraPose(
  mode: AdaptedCameraMode,
  desktopPos: THREE.Vector3,
  desktopTarget: THREE.Vector3,
  width: number,
  height: number,
  fovDeg: number,
): AdaptedCameraPose {
  const pos = desktopPos.clone();
  const target = desktopTarget.clone();

  if (!isMobileCameraViewport(width, height)) {
    return { pos, target };
  }

  const aspect = width / height;
  const halfTanV = Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5));
  const halfTanH = Math.max(0.08, halfTanV * aspect);

  const offset = pos.clone().sub(target);
  const desktopDist = offset.length();
  if (desktopDist < 1e-5) {
    return { pos, target };
  }
  const dir = offset.clone().divideScalar(desktopDist);

  // Target world-space horizontal spans to keep completely visible with clean margin
  let fitWidth: number;
  let maxDist: number;
  if (mode === 'bookOpen') {
    // Open hardcover diary spread (~0.305m wide) + comfortable breathing margin
    fitWidth = 0.34;
    maxDist = 0.95;
  } else if (mode === 'works') {
    // 16:9 desk monitor screen (~0.592m wide) + bezel/frame margin
    fitWidth = 0.635;
    maxDist = 1.45;
  } else {
    // Default tabletop + closed diary + cozy bedroom surroundings
    fitWidth = 0.78;
    maxDist = 1.55;
  }

  const requiredDist = fitWidth / (2 * halfTanH);
  const adaptedDist = THREE.MathUtils.clamp(
    Math.max(desktopDist, requiredDist),
    desktopDist,
    maxDist,
  );

  pos.copy(target).addScaledVector(dir, adaptedDist);
  return { pos, target };
}

/**
 * Computes mobile framing adjustments for the camera-parented handheld phone rig.
 * Desktop viewports always receive the exact original values ({ zoomedFov: 43, zOffset: 0, yOffset: 0 }).
 */
export function computePhoneMobileFraming(
  width: number,
  height: number,
): PhoneMobileFraming {
  if (!isMobileCameraViewport(width, height)) {
    return {
      zoomedFov: DESKTOP_PHONE_ZOOM_FOV,
      zOffset: 0,
      yOffset: 0,
    };
  }

  const aspect = width / height;
  const t = THREE.MathUtils.clamp((1.0 - aspect) / (1.0 - 0.45), 0, 1);
  const zoomedFov = DESKTOP_PHONE_ZOOM_FOV + t * 5; // 43..48 deg on portrait
  const halfTanH = Math.max(
    0.08,
    Math.tan(THREE.MathUtils.degToRad(zoomedFov * 0.5)) * aspect,
  );

  // Phone screen (0.068m) + bezel/hand clearance (~0.098m total horizontal span)
  const basePhoneZ = 0.198;
  const fitPhoneWidth = 0.098;
  const requiredZ = Math.min(0.32, Math.max(basePhoneZ, fitPhoneWidth / (2 * halfTanH)));
  const zOffset = -(requiredZ - basePhoneZ);
  // Subtle downward shift on tall portrait screens so phone clears top HUD nav cleanly
  const yOffset = -0.005 * t;

  return { zoomedFov, zOffset, yOffset };
}
