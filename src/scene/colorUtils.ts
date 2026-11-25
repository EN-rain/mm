import * as THREE from 'three';

/**
 * Constructs a THREE.Color whose linear RGB channels match the raw 0-1 hex
 * components from Three.js r128 (prior to ColorManagement sRGB->linear decoding).
 */
export function linearHex(hex: number): THREE.Color {
  return new THREE.Color().setRGB(
    ((hex >> 16) & 255) / 255,
    ((hex >> 8) & 255) / 255,
    (hex & 255) / 255,
    THREE.LinearSRGBColorSpace,
  );
}
