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
 * Returns true strictly for portrait/narrow viewports and landscape phones.
 * Standard desktop/landscape viewports (> 768px wide, aspect >= 1.0, and height > 500px)
 * always return false so desktop camera behavior stays 100% untouched.
 */
export function isMobileCameraViewport(width: number, height: number): boolean {
  if (width <= 0 || height <= 0) return false;
  const aspect = width / height;
  return aspect < 1.0 || width <= 768 || (height <= 500 && width <= 1024);
}

/**
 * Returns true when a mobile phone is held sideways (landscape).
 * Desktop monitors and narrow desktop browser windows (fine pointer + height > 500)
 * always return false.
 */
export function isMobilePhoneLandscape(
  width: number,
  height: number,
  isCoarsePointer = false,
): boolean {
  if (width <= 0 || height <= 0 || width <= height) return false;
  return (height <= 500 && width <= 1024) || (isCoarsePointer && width <= 960 && height <= 560);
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
 * Adapts a desktop camera pose (position & lookAt target) for narrow/portrait
 * mobile viewports:
 * - 'default': pulls back cleanly so the tabletop + closed diary fit horizontally.
 * - 'bookOpen': zooms strictly onto the single LEFT diary page (image above,
 *   description below) so text and photos are large and crisp on phones.
 * - 'works': zooms closely onto the 2x3 app icons cluster on the desk monitor
 *   (caller passes the apps-cluster pose on mobile) so icons are large and easy to tap.
 *
 * Desktop viewports always receive exact untouched clones of desktopPos & desktopTarget.
 */
export const MOBILE_BOOK_LEFT_PAGE_OFFSET_X = -0.0805;
export const MOBILE_BOOK_LEFT_PAGE_OFFSET_Z = -0.008;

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
  const halfTanV = Math.max(0.08, Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5)));
  const halfTanH = Math.max(0.08, halfTanV * aspect);

  const offset = pos.clone().sub(target);
  const desktopDist = offset.length();
  if (desktopDist < 1e-5) {
    return { pos, target };
  }
  const dir = offset.clone().divideScalar(desktopDist);

  if (mode === 'bookOpen') {
    // Shift camera & target directly over the single LEFT page of the open hardcover book
    target.x += MOBILE_BOOK_LEFT_PAGE_OFFSET_X;
    target.z += MOBILE_BOOK_LEFT_PAGE_OFFSET_Z;

    // Single left page is ~0.159m wide x 0.198m tall; frame snugly with clean margin
    const fitWidth = 0.178;
    const fitHeight = 0.248;
    const requiredDistH = fitWidth / (2 * halfTanH);
    const requiredDistV = fitHeight / (2 * halfTanV);
    const adaptedDist = THREE.MathUtils.clamp(
      Math.max(requiredDistH, requiredDistV),
      0.20,
      0.56,
    );

    pos.copy(target).addScaledVector(dir, adaptedDist);
    return { pos, target };
  }

  if (mode === 'works') {
    // Zoom closely onto the 2x3 app icons cluster (~0.127m wide x 0.185m tall) on the monitor
    const fitWidth = 0.215;
    const fitHeight = 0.285;
    const requiredDistH = fitWidth / (2 * halfTanH);
    const requiredDistV = fitHeight / (2 * halfTanV);
    const adaptedDist = THREE.MathUtils.clamp(
      Math.max(requiredDistH, requiredDistV),
      0.22,
      0.64,
    );

    pos.copy(target).addScaledVector(dir, adaptedDist);
    return { pos, target };
  }

  // Default tabletop + closed diary + cozy bedroom surroundings
  const fitWidth = 0.78;
  const maxDist = 1.55;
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
