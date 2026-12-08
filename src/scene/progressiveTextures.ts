import * as THREE from 'three';

export interface MipDimensions {
  width: number;
  height: number;
  isDownsampled: boolean;
}

/**
 * Computes low-resolution mipmap dimensions (defaulting to Mip Level 2 = 1/4 width & height,
 * capped to `maxLowResDim = 128` while preserving aspect ratio) for fast Stage 1 startup uploads.
 */
export function computeLowResMipDimensions(
  fullWidth: number,
  fullHeight: number,
  maxLowResDim = 128,
  minLowResDim = 32,
): MipDimensions {
  const safeW = Math.max(1, Math.floor(fullWidth));
  const safeH = Math.max(1, Math.floor(fullHeight));
  if (safeW <= maxLowResDim && safeH <= maxLowResDim) {
    return {
      width: safeW,
      height: safeH,
      isDownsampled: false,
    };
  }

  // Target Mip Level 2 (1/4 linear scale = 1/16 pixel count), clamped within [minLowResDim, maxLowResDim]
  const quarterMax = Math.max(
    minLowResDim,
    Math.min(maxLowResDim, Math.floor(Math.max(safeW, safeH) / 4)),
  );
  const scale = quarterMax / Math.max(safeW, safeH);
  const mipW = Math.max(1, Math.round(safeW * scale));
  const mipH = Math.max(1, Math.round(safeH * scale));

  return {
    width: mipW,
    height: mipH,
    isDownsampled: mipW < safeW || mipH < safeH,
  };
}

/**
 * Builds a lightweight low-resolution mipmap `THREE.CanvasTexture` from a source texture image.
 * Disables mipmap chain generation on the temporary proxy so Stage 1 GPU upload is instantaneous.
 */
export function createLowResMipTextureProxy(
  srcTex: THREE.Texture,
  maxLowResDim = 128,
): { proxyTex: THREE.Texture; isProxy: boolean } {
  const srcImg = srcTex.image as
    | (HTMLImageElement | HTMLCanvasElement | ImageBitmap)
    | undefined;
  if (!srcImg || !('width' in srcImg) || srcImg.width <= 0 || srcImg.height <= 0) {
    return { proxyTex: srcTex, isProxy: false };
  }

  const mip = computeLowResMipDimensions(srcImg.width, srcImg.height, maxLowResDim);
  if (!mip.isDownsampled) {
    return { proxyTex: srcTex, isProxy: false };
  }

  const canvas = document.createElement('canvas');
  canvas.width = mip.width;
  canvas.height = mip.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { proxyTex: srcTex, isProxy: false };
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'low';
  ctx.drawImage(srcImg as CanvasImageSource, 0, 0, mip.width, mip.height);

  const proxyTex = new THREE.CanvasTexture(canvas);
  proxyTex.colorSpace = srcTex.colorSpace || THREE.SRGBColorSpace;
  proxyTex.wrapS = srcTex.wrapS;
  proxyTex.wrapT = srcTex.wrapT;
  proxyTex.flipY = srcTex.flipY;
  proxyTex.repeat.copy(srcTex.repeat);
  proxyTex.offset.copy(srcTex.offset);
  proxyTex.center.copy(srcTex.center);
  proxyTex.rotation = srcTex.rotation;
  proxyTex.generateMipmaps = false;
  proxyTex.minFilter = THREE.LinearFilter;
  proxyTex.magFilter = THREE.LinearFilter;
  proxyTex.anisotropy = 1;
  proxyTex.needsUpdate = true;

  return { proxyTex, isProxy: true };
}

/**
 * Swaps all material `.map` (and matching `.emissiveMap`) references from `lowResTex`
 * to `highResTex`, then disposes `lowResTex`.
 */
export function swapMaterialTextureReferences(
  materials: ReadonlyArray<THREE.MeshLambertMaterial>,
  lowResTex: THREE.Texture,
  highResTex: THREE.Texture,
): number {
  let swappedCount = 0;
  for (let i = 0; i < materials.length; i++) {
    const mat = materials[i];
    let touched = false;
    if (mat.map === lowResTex) {
      mat.map = highResTex;
      touched = true;
    }
    if (mat.emissiveMap === lowResTex) {
      mat.emissiveMap = highResTex;
      touched = true;
    }
    if (touched) {
      mat.needsUpdate = true;
      swappedCount += 1;
    }
  }
  if (lowResTex !== highResTex) {
    lowResTex.dispose();
  }
  return swappedCount;
}
