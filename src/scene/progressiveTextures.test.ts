import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  computeLowResMipDimensions,
  swapMaterialTextureReferences,
} from './progressiveTextures';

describe('progressiveTextures mipmap downsampling and high-res swap', () => {
  it('computeLowResMipDimensions downsamples large textures to Mip Level 2 capped at maxLowResDim while preserving aspect ratio', () => {
    const m1024 = computeLowResMipDimensions(1024, 1024, 128);
    expect(m1024).toEqual({
      width: 128,
      height: 128,
      isDownsampled: true,
    });

    const mRect = computeLowResMipDimensions(2048, 1024, 128);
    expect(mRect).toEqual({
      width: 128,
      height: 64,
      isDownsampled: true,
    });

    const m256 = computeLowResMipDimensions(256, 256, 128);
    expect(m256).toEqual({
      width: 64,
      height: 64,
      isDownsampled: true,
    });
  });

  it('computeLowResMipDimensions leaves textures already at or below maxLowResDim untouched', () => {
    const small = computeLowResMipDimensions(64, 64, 128);
    expect(small).toEqual({
      width: 64,
      height: 64,
      isDownsampled: false,
    });
  });

  it('swapMaterialTextureReferences replaces map and emissiveMap across all sharing materials and disposes the low-res proxy', () => {
    const lowResTex = new THREE.Texture();
    const highResTex = new THREE.Texture();
    const unrelatedTex = new THREE.Texture();

    let lowResDisposed = false;
    lowResTex.addEventListener('dispose', () => {
      lowResDisposed = true;
    });

    const matA = new THREE.MeshLambertMaterial({ map: lowResTex });
    const matB = new THREE.MeshLambertMaterial({
      map: lowResTex,
      emissiveMap: lowResTex,
    });
    const matC = new THREE.MeshLambertMaterial({ map: unrelatedTex });

    const swapped = swapMaterialTextureReferences([matA, matB, matC], lowResTex, highResTex);
    expect(swapped).toBe(2);
    expect(matA.map).toBe(highResTex);
    expect(matB.map).toBe(highResTex);
    expect(matB.emissiveMap).toBe(highResTex);
    expect(matC.map).toBe(unrelatedTex);
    expect(lowResDisposed).toBe(true);

    highResTex.dispose();
    unrelatedTex.dispose();
    matA.dispose();
    matB.dispose();
    matC.dispose();
  });
});
