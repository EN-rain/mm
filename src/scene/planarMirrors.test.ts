import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { computeMirrorCrop, createPlanarMirrors } from './planarMirrors';

describe('vanity reflection target', () => {
  it('uses display-density bounds and adds a clipped filtering guard band', () => {
    expect(computeMirrorCrop(1200, 800, 0.25, 0.5, 0.25, 0.5))
      .toEqual({ x: 298, y: 198, width: 304, height: 204 });
    expect(computeMirrorCrop(1200, 800, -0.5, 0.25, 0.75, 1.5))
      .toEqual({ x: 0, y: 598, width: 302, height: 202 });
    expect(computeMirrorCrop(1200, 800))
      .toEqual({ x: 0, y: 0, width: 1200, height: 800 });
  });

  it('crops allocation without changing projected mirror texel density or alignment', () => {
    const scene = new THREE.Scene();
    const width = 1200;
    const height = 800;
    let target: THREE.WebGLRenderTarget | null = null;
    const render = vi.fn();
    const renderer = {
      capabilities: { maxTextureSize: 8192, isWebGL2: true },
      shadowMap: { autoUpdate: true },
      getRenderTarget: () => target,
      setRenderTarget: (value: THREE.WebGLRenderTarget | null) => { target = value; },
      render,
      autoClear: true,
    } as unknown as THREE.WebGLRenderer;
    const mirrors = createPlanarMirrors({ roomRoot: scene, renderer, rtWidth: width, rtHeight: height, isSoftwareGl: true });
    const mirror = scene.children[0] as THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.05, 30);
    camera.position.copy(mirror.position).add(new THREE.Vector3(0.11, 0.25, 1.2));
    camera.lookAt(mirror.position);
    mirrors.render(renderer, scene, camera, true);
    expect(render).toHaveBeenCalledTimes(1);
    const texture = mirror.material.uniforms.tDiffuse.value as THREE.Texture;
    const matrix = mirror.material.uniforms.uTextureMatrix.value as THREE.Matrix4;
    const image = texture.image as { width: number; height: number };
    expect(image.width).toBeLessThan(width / 2);
    expect(image.height).toBeLessThan(height / 2);
    expect(target).toBeNull();
    expect(renderer.shadowMap.autoUpdate).toBe(true);

    const screen = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mirror.matrixWorld);
    const a = new THREE.Vector4(-0.13, -0.15, 0, 1);
    const b = new THREE.Vector4(0.13, 0.15, 0, 1);
    const pa = a.clone().applyMatrix4(screen);
    const pb = b.clone().applyMatrix4(screen);
    a.applyMatrix4(matrix);
    b.applyMatrix4(matrix);
    expect(Math.abs(b.x / b.w - a.x / a.w) * image.width)
      .toBeCloseTo(Math.abs(pb.x / pb.w - pa.x / pa.w) * width / 2, 5);
    expect(Math.abs(b.y / b.w - a.y / a.w) * image.height)
      .toBeCloseTo(Math.abs(pb.y / pb.w - pa.y / pa.w) * height / 2, 5);
    expect(a.x / a.w).toBeGreaterThan(0);
    expect(a.y / a.w).toBeGreaterThan(0);
    expect(b.x / b.w).toBeGreaterThan(0);
    expect(b.y / b.w).toBeGreaterThan(0);

    camera.lookAt(camera.position.clone().add(new THREE.Vector3(0, 0, 1)));
    mirrors.render(renderer, scene, camera, true);
    expect(render).toHaveBeenCalledTimes(1);
    mirrors.dispose();
  });
});
