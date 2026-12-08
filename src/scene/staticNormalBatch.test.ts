import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { MeshNormalEntry } from '../types/scene';
import { buildStaticNormalBatch } from './staticNormalBatch';

describe('buildStaticNormalBatch lossless normal-pass batching', () => {
  it('merges static FrontSide and DoubleSide meshes into 2 draw calls with position+normal only', () => {
    const frontMat = new THREE.MeshNormalMaterial({ side: THREE.FrontSide });
    const doubleMat = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
    const litMat = new THREE.MeshLambertMaterial({ color: 0xffffff });

    const root = new THREE.Group();
    const box1 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), litMat);
    box1.position.set(1, 2, 3);
    const box2 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), litMat);
    box2.position.set(-2, 0, 1);
    const plane1 = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), litMat);
    plane1.position.set(0, 1, -1);
    root.add(box1, box2, plane1);
    root.updateMatrixWorld(true);

    const entries: MeshNormalEntry[] = [
      { mesh: box1, isArray: false, litMats: [litMat], normalMats: [frontMat] },
      { mesh: box2, isArray: false, litMats: [litMat], normalMats: [frontMat] },
      { mesh: plane1, isArray: false, litMats: [litMat], normalMats: [doubleMat] },
    ];

    const batch = buildStaticNormalBatch({
      meshEntries: entries,
      normalMatFront: frontMat,
      normalMatDouble: doubleMat,
      dynamicRoots: [],
    });

    try {
      expect(batch.batchedSourceMeshCount).toBe(3);
      expect(batch.staticDrawCallCount).toBe(2);
      expect(batch.dynamicEntries.length).toBe(0);

      // Verify UVs were stripped and only position + normal remain
      for (const child of batch.scene.children) {
        const m = child as THREE.Mesh;
        expect(m.geometry.getAttribute('position')).toBeDefined();
        expect(m.geometry.getAttribute('normal')).toBeDefined();
        expect(m.geometry.getAttribute('uv')).toBeUndefined();
      }
    } finally {
      batch.dispose();
      frontMat.dispose();
      doubleMat.dispose();
      litMat.dispose();
      box1.geometry.dispose();
      box2.geometry.dispose();
      plane1.geometry.dispose();
    }
  });

  it('keeps dynamic subtrees unbatched and skips hidden objects', () => {
    const frontMat = new THREE.MeshNormalMaterial({ side: THREE.FrontSide });
    const doubleMat = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
    const litMat = new THREE.MeshLambertMaterial({ color: 0xffffff });

    const staticMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), litMat);
    const dynamicRoot = new THREE.Group();
    const bookMesh = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 0.4), litMat);
    dynamicRoot.add(bookMesh);
    const hiddenMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), litMat);

    staticMesh.updateMatrixWorld(true);
    dynamicRoot.updateMatrixWorld(true);
    hiddenMesh.updateMatrixWorld(true);

    const entries: MeshNormalEntry[] = [
      { mesh: staticMesh, isArray: false, litMats: [litMat], normalMats: [frontMat] },
      { mesh: bookMesh, isArray: false, litMats: [litMat], normalMats: [frontMat] },
      { mesh: hiddenMesh, isArray: false, litMats: [litMat], normalMats: [doubleMat] },
    ];

    const batch = buildStaticNormalBatch({
      meshEntries: entries,
      normalMatFront: frontMat,
      normalMatDouble: doubleMat,
      dynamicRoots: [dynamicRoot],
      hiddenObjects: [hiddenMesh],
    });

    try {
      expect(batch.batchedSourceMeshCount).toBe(1);
      expect(batch.staticDrawCallCount).toBe(1);
      expect(batch.dynamicEntries).toHaveLength(1);
      expect(batch.dynamicEntries[0].mesh).toBe(bookMesh);
      expect(batch.dynamicRoots).toEqual([dynamicRoot]);
    } finally {
      batch.dispose();
      frontMat.dispose();
      doubleMat.dispose();
      litMat.dispose();
      staticMesh.geometry.dispose();
      bookMesh.geometry.dispose();
      hiddenMesh.geometry.dispose();
    }
  });

  it('reverses triangle winding on negatively-scaled FrontSide meshes so faces are never culled', () => {
    const frontMat = new THREE.MeshNormalMaterial({ side: THREE.FrontSide });
    const doubleMat = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
    const litMat = new THREE.MeshLambertMaterial({ color: 0xffffff });

    // Single triangle in XY plane facing +Z
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
    );
    geo.setAttribute(
      'normal',
      new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3),
    );

    const mirrored = new THREE.Mesh(geo, litMat);
    mirrored.scale.set(-1, 1, 1);
    mirrored.updateMatrixWorld(true);

    const batch = buildStaticNormalBatch({
      meshEntries: [{ mesh: mirrored, isArray: false, litMats: [litMat], normalMats: [frontMat] }],
      normalMatFront: frontMat,
      normalMatDouble: doubleMat,
      dynamicRoots: [],
    });

    try {
      const merged = (batch.scene.children[0] as THREE.Mesh).geometry;
      const p = merged.getAttribute('position');
      const idx = merged.getIndex();
      expect(idx).not.toBeNull();
      const i0 = idx!.getX(0);
      const i1 = idx!.getX(1);
      const i2 = idx!.getX(2);
      const v0 = new THREE.Vector3(p.getX(i0), p.getY(i0), p.getZ(i0));
      const v1 = new THREE.Vector3(p.getX(i1), p.getY(i1), p.getZ(i1));
      const v2 = new THREE.Vector3(p.getX(i2), p.getY(i2), p.getZ(i2));
      const faceNormal = new THREE.Vector3()
        .subVectors(v1, v0)
        .cross(new THREE.Vector3().subVectors(v2, v0));
      // Winding must still face +Z so FrontSide culling preserves the triangle
      expect(faceNormal.z).toBeGreaterThan(0);
    } finally {
      batch.dispose();
      frontMat.dispose();
      doubleMat.dispose();
      litMat.dispose();
      geo.dispose();
    }
  });

  it('preserves indexed unique vertices with Uint16Array and slices multi-material groups accurately', () => {
    const frontMat = new THREE.MeshNormalMaterial({ side: THREE.FrontSide });
    const doubleMat = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
    const litMatA = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const litMatB = new THREE.MeshLambertMaterial({ color: 0xdddddd });

    // BoxGeometry has 24 unique vertices and 36 indices across 6 face groups (6 indices each)
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    boxGeo.clearGroups();
    boxGeo.addGroup(0, 18, 0); // 3 faces -> FrontSide
    boxGeo.addGroup(18, 18, 1); // 3 faces -> DoubleSide

    const multiMesh = new THREE.Mesh(boxGeo, [litMatA, litMatB]);
    multiMesh.position.set(1.5, -0.5, 2.0);
    multiMesh.updateMatrixWorld(true);

    const batch = buildStaticNormalBatch({
      meshEntries: [
        {
          mesh: multiMesh,
          isArray: true,
          litMats: [litMatA, litMatB],
          normalMats: [frontMat, doubleMat],
        },
      ],
      normalMatFront: frontMat,
      normalMatDouble: doubleMat,
      dynamicRoots: [],
    });

    try {
      expect(batch.staticDrawCallCount).toBe(2);
      const frontGeo = (batch.scene.children[0] as THREE.Mesh).geometry;
      const doubleGeo = (batch.scene.children[1] as THREE.Mesh).geometry;
      // Each half-box references 12 unique vertices and 18 indices (no un-indexing bloat)
      expect(frontGeo.getAttribute('position').count).toBe(12);
      expect(frontGeo.getIndex()!.count).toBe(18);
      expect(frontGeo.getIndex()!.array).toBeInstanceOf(Uint16Array);
      expect(doubleGeo.getAttribute('position').count).toBe(12);
      expect(doubleGeo.getIndex()!.count).toBe(18);
      expect(doubleGeo.getIndex()!.array).toBeInstanceOf(Uint16Array);
    } finally {
      batch.dispose();
      frontMat.dispose();
      doubleMat.dispose();
      litMatA.dispose();
      litMatB.dispose();
      boxGeo.dispose();
    }
  });

  it('accurately de-quantizes KHR_mesh_quantization normalized Int16Array positions beyond [-1, 1]', () => {
    const frontMat = new THREE.MeshNormalMaterial({ side: THREE.FrontSide });
    const doubleMat = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
    const litMat = new THREE.MeshLambertMaterial({ color: 0xffffff });

    // Simulate KHR_mesh_quantization: normalized Int16Array positions + Int8Array normals
    const geo = new THREE.BufferGeometry();
    const posInt16 = new Int16Array([
      0, 0, 0,
      32767, 0, 0,
      0, 32767, 0,
    ]);
    const normInt8 = new Int8Array([
      0, 0, 127,
      0, 0, 127,
      0, 0, 127,
    ]);
    geo.setAttribute('position', new THREE.BufferAttribute(posInt16, 3, true));
    geo.setAttribute('normal', new THREE.BufferAttribute(normInt8, 3, true));

    const pianoMesh = new THREE.Mesh(geo, litMat);
    pianoMesh.position.set(2.62, 0.5, -1.56);
    pianoMesh.updateMatrixWorld(true);

    const batch = buildStaticNormalBatch({
      meshEntries: [{ mesh: pianoMesh, isArray: false, litMats: [litMat], normalMats: [doubleMat] }],
      normalMatFront: frontMat,
      normalMatDouble: doubleMat,
      dynamicRoots: [],
    });

    try {
      const merged = (batch.scene.children[0] as THREE.Mesh).geometry;
      const p = merged.getAttribute('position');
      expect(p.array).toBeInstanceOf(Float32Array);
      expect(p.getX(0)).toBeCloseTo(2.62, 3);
      expect(p.getY(0)).toBeCloseTo(0.5, 3);
      expect(p.getZ(0)).toBeCloseTo(-1.56, 3);
      expect(p.getX(1)).toBeCloseTo(3.62, 3);
      expect(p.getY(2)).toBeCloseTo(1.5, 3);
    } finally {
      batch.dispose();
      frontMat.dispose();
      doubleMat.dispose();
      litMat.dispose();
      geo.dispose();
    }
  });

  it('incrementally syncs Stage 2 dynamic subtrees without rebuilding static geometry', () => {
    const frontMat = new THREE.MeshNormalMaterial({ side: THREE.FrontSide });
    const doubleMat = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
    const litMat = new THREE.MeshLambertMaterial({ color: 0xffffff });

    const staticMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), litMat);
    const bookRoot = new THREE.Group();
    const bookMesh = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 0.4), litMat);
    bookRoot.add(bookMesh);
    staticMesh.updateMatrixWorld(true);
    bookRoot.updateMatrixWorld(true);

    const entries: MeshNormalEntry[] = [
      { mesh: staticMesh, isArray: false, litMats: [litMat], normalMats: [frontMat] },
      { mesh: bookMesh, isArray: false, litMats: [litMat], normalMats: [frontMat] },
    ];

    const batch = buildStaticNormalBatch({
      meshEntries: entries,
      normalMatFront: frontMat,
      normalMatDouble: doubleMat,
      dynamicRoots: [bookRoot],
    });

    const phoneRoot = new THREE.Group();
    const phoneMesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.2, 0.02), litMat);
    phoneRoot.add(phoneMesh);

    try {
      const staticBatchMeshBefore = batch.scene.children[0];
      entries.push({ mesh: phoneMesh, isArray: false, litMats: [litMat], normalMats: [frontMat] });
      batch.syncDynamicSubtrees(entries, [bookRoot, phoneRoot]);

      expect(batch.sourceMeshCount).toBe(3);
      expect(batch.dynamicRoots).toEqual([bookRoot, phoneRoot]);
      expect(batch.dynamicEntries).toHaveLength(2);
      expect(batch.dynamicEntries[1].mesh).toBe(phoneMesh);
      expect(batch.scene.children[0]).toBe(staticBatchMeshBefore);
    } finally {
      batch.dispose();
      frontMat.dispose();
      doubleMat.dispose();
      litMat.dispose();
      staticMesh.geometry.dispose();
      bookMesh.geometry.dispose();
      phoneMesh.geometry.dispose();
    }
  });
});
