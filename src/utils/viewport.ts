/**
 * Pure viewport classification helpers with zero Three.js dependency
 * so UI hooks do not pull three-vendor into the initial entry chunk.
 */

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
