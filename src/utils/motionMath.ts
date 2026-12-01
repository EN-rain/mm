/**
 * Computes a frame-rate-independent exponential smoothing factor in [0, 1]
 * so motion converges at the exact same real-world rate across 60Hz, 120Hz, 144Hz, and 240Hz+ displays.
 */
export function computeExpDampAlpha(ratePerSec: number, dtSec: number): number {
  if (!Number.isFinite(dtSec) || dtSec <= 0 || !Number.isFinite(ratePerSec) || ratePerSec <= 0) {
    return 0;
  }
  const clampedDt = Math.min(dtSec, 0.25);
  return 1 - Math.exp(-ratePerSec * clampedDt);
}
