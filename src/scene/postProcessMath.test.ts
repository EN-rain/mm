import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyFoldedAoRotRad,
  canReuseGeometryBuffers,
  computeInkAntiAliasMix,
  evaluateAoTapBranchless,
  isSkyPackedDepthHi,
  packAoDepthHi,
  planStationaryBackdropPass,
  selectDeferredPrefetchEntries,
  smoothstep,
} from './postProcessMath';

describe('postProcessMath lossless shader & prefetch equivalences', () => {
  it('pre-folded rotRad matrix matches (rot * v) * rad to floating-point precision', () => {
    const angles = [0, 0.37, Math.PI / 4, 1.91, Math.PI, 4.72, 6.1];
    const offsets: Array<[number, number]> = [
      [0.35, 0.0],
      [-0.3016, 0.2762],
      [0.041, -0.4664],
      [0.592, 0.806],
    ];
    const radX = 0.0125;
    const radY = 0.0222;

    for (const ang of angles) {
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      for (const [ox, oy] of offsets) {
        // Reference GLSL: (mat2(ca, -sa, sa, ca) * vec2(ox, oy)) * vec2(radX, radY)
        const refX = (ca * ox + sa * oy) * radX;
        const refY = (-sa * ox + ca * oy) * radY;

        const folded = applyFoldedAoRotRad(ca, sa, radX, radY, ox, oy);
        assert.ok(Math.abs(folded.x - refX) < 1e-15, `x mismatch for ang=${ang}`);
        assert.ok(Math.abs(folded.y - refY) < 1e-15, `y mismatch for ang=${ang}`);
      }
    }
  });

  it('branchless spec-compliant aoTap equals the original branched formula across all depths', () => {
    const referenceBranched = (dC: number, sampleDepth: number) => {
      const diff = dC - sampleDepth;
      if (diff <= 0.014 || diff >= 0.48) return 0.0;
      return smoothstep(0.014, 0.095, diff) * (1 - smoothstep(0.08, 0.48, diff));
    };

    const diffs = [-0.5, 0.0, 0.0139, 0.014, 0.0141, 0.05, 0.08, 0.095, 0.25, 0.4799, 0.48, 0.481, 2.0];
    for (const diff of diffs) {
      const dC = 3.0;
      const sampleDepth = dC - diff;
      const expected = referenceBranched(dC, sampleDepth);
      const actual = evaluateAoTapBranchless(dC, sampleDepth);
      assert.ok(Math.abs(actual - expected) < 1e-15, `diff=${diff}: got ${actual}, expected ${expected}`);
    }
  });

  it('sky depth threshold cleanly separates all non-sky packed depths from sky pixels', () => {
    const far = 45;
    // Sky pixels at or past far * 0.95 must trigger early-out
    assert.equal(isSkyPackedDepthHi(packAoDepthHi(far * 0.95, far)), true);
    assert.equal(isSkyPackedDepthHi(packAoDepthHi(far, far)), true);

    // Every valid geometry depth below far * 0.95 must NOT trigger early-out
    const geomDepths = [0.04, 0.5, 2.0, 10.0, 30.0, far * 0.94999];
    for (const d of geomDepths) {
      assert.equal(isSkyPackedDepthHi(packAoDepthHi(d, far)), false, `false sky hit at d=${d}`);
    }
  });

  it('deferred prefetch filter excludes scene textures and THREE.Cache-managed URLs without duplicates', () => {
    const entries = [
      { href: '/assets/desktop-wallpaper.webp?v=4', category: 'desktop-os' as const },
      { href: '/assets/window-scenery.webp?v=1', category: 'scene-texture' as const },
      { href: '/assets/diary/about.webp', category: 'diary' as const },
      { href: '/assets/diary/about.webp', category: 'diary' as const },
      { href: '/assets/raiden_sleeve_hd.webp?v=6', category: 'scene-texture' as const },
      { href: '/assets/desktop/icon-chemquest.webp', category: 'desktop-os' as const },
    ];
    const managed = new Set(['/assets/desktop-wallpaper.webp?v=4', '/assets/window-scenery.webp?v=1']);

    const selected = selectDeferredPrefetchEntries(entries, managed);
    assert.deepEqual(
      selected.map((e) => e.href),
      ['/assets/diary/about.webp', '/assets/desktop/icon-chemquest.webp'],
    );
  });

  it('canReuseGeometryBuffers returns true only when camera, projection, and static geometry match', () => {
    const identity = [
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ];
    const baseInput = {
      buffersValid: true,
      isDynamicGeometry: false,
      meshEntriesCount: 42,
      cachedMeshEntriesCount: 42,
      cameraFov: 40,
      cachedCameraFov: 40,
      cameraAspect: 16 / 9,
      cachedCameraAspect: 16 / 9,
      cameraMatrixElements: identity,
      cachedMatrixElements: [...identity],
    };

    assert.equal(canReuseGeometryBuffers(baseInput), true);

    // Floating-point jitter below epsilon still hits cache
    const tinyJitter = [...identity];
    tinyJitter[12] += 1e-7;
    assert.equal(
      canReuseGeometryBuffers({
        ...baseInput,
        cameraFov: 40 + 1e-7,
        cameraAspect: 16 / 9 - 1e-7,
        cameraMatrixElements: tinyJitter,
      }),
      true,
    );

    // Any invalidation condition forces a fresh Pass 2 + SSAO render
    assert.equal(canReuseGeometryBuffers({ ...baseInput, buffersValid: false }), false);
    assert.equal(canReuseGeometryBuffers({ ...baseInput, isDynamicGeometry: true }), false);
    assert.equal(canReuseGeometryBuffers({ ...baseInput, meshEntriesCount: 0, cachedMeshEntriesCount: 0 }), false);
    assert.equal(canReuseGeometryBuffers({ ...baseInput, meshEntriesCount: 43 }), false);
    assert.equal(canReuseGeometryBuffers({ ...baseInput, cameraFov: 40.01 }), false);
    assert.equal(canReuseGeometryBuffers({ ...baseInput, cameraAspect: 16 / 9 + 0.001 }), false);

    // Any change across the 16-element camera matrix invalidates cache
    for (let idx = 0; idx < 16; idx++) {
      const moved = [...identity];
      moved[idx] += 1e-4;
      assert.equal(
        canReuseGeometryBuffers({ ...baseInput, cameraMatrixElements: moved }),
        false,
        `expected cache miss when matrix element ${idx} changed`,
      );
    }
  });

  it('planStationaryBackdropPass transitions cleanly across moving, capture, reuse, and invalidation', () => {
    const base = {
      supportsBlit: true,
      reuseGeometryPasses: true,
      isDynamicGeometry: false,
      staticBackdropValid: false,
      hasAmbientOverlays: true,
    };

    // First settled frame captures static backdrop
    assert.equal(planStationaryBackdropPass(base), 'capture');

    // Subsequent settled frames reuse blitted backdrop + draw only ambient overlays
    assert.equal(planStationaryBackdropPass({ ...base, staticBackdropValid: true }), 'reuse');

    // Moving camera, dynamic geometry, missing blit support, or no overlays bypass cleanly
    assert.equal(planStationaryBackdropPass({ ...base, reuseGeometryPasses: false, staticBackdropValid: true }), 'bypass');
    assert.equal(planStationaryBackdropPass({ ...base, isDynamicGeometry: true, staticBackdropValid: true }), 'bypass');
    assert.equal(planStationaryBackdropPass({ ...base, supportsBlit: false, staticBackdropValid: true }), 'bypass');
    assert.equal(planStationaryBackdropPass({ ...base, hasAmbientOverlays: false, staticBackdropValid: true }), 'bypass');
  });
});

describe('ink anti-aliasing coverage', () => {
  const scene = [0.5, 0.5, 0.5, 0.5] as const;

  it('keeps UI and uninked room pixels unfiltered even at strong contrast', () => {
    assert.equal(computeInkAntiAliasMix(0, [0.7, 0.7, 0.7, 0.7], 0.8), 0);
    assert.equal(computeInkAntiAliasMix(0.8, [0.5, 0, 0.5, 0.5], 0.8), 0);
    assert.equal(computeInkAntiAliasMix(0.5, scene, 0.8), 0);
  });

  it('ramps smoothly around a moving faint line and limits the mix for clear ink', () => {
    const subtle = computeInkAntiAliasMix(0.52, scene, 0.055);
    const more = computeInkAntiAliasMix(0.54, scene, 0.075);
    assert.ok(subtle > 0 && more > subtle && more < 0.7);
    assert.equal(computeInkAntiAliasMix(0.5, [0.5, 0.7, 0.5, 0.5], 0.8), 0.7);
    assert.equal(computeInkAntiAliasMix(0.8, scene, 0.01), 0);
  });
});
