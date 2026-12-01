import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  SHADER_WARMUP_STAGES,
  collectTexturesFromObject,
  computeWarmupStageProgress,
  runShaderWarmupSequence,
  type ShaderWarmupStageId,
} from '../src/scene/shaderWarmup';

test('computeWarmupStageProgress maps stage completion monotonically across startPct..endPct', () => {
  assert.equal(computeWarmupStageProgress(0, 5, 90, 99), 90);
  assert.equal(computeWarmupStageProgress(5, 5, 90, 99), 99);
  assert.equal(computeWarmupStageProgress(99, 5, 90, 99), 99);
  assert.equal(computeWarmupStageProgress(-2, 5, 90, 99), 90);

  let prev = 90;
  for (let i = 0; i <= SHADER_WARMUP_STAGES.length; i++) {
    const pct = computeWarmupStageProgress(i, SHADER_WARMUP_STAGES.length, 90, 99);
    assert.ok(pct >= prev, `expected monotonic progress: ${pct} >= ${prev}`);
    prev = pct;
  }
});

test('collectTexturesFromObject deduplicates textures from standard materials and ShaderMaterial uniforms', () => {
  const texA = new THREE.Texture();
  const texB = new THREE.Texture();
  const rtTex = new THREE.Texture();
  (rtTex as unknown as { isRenderTargetTexture: boolean }).isRenderTargetTexture = true;

  const root = new THREE.Group();
  const m1 = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshLambertMaterial({ map: texA }),
  );
  const m2 = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: texB },
        uShared: { value: texA },
        tDiffuse: { value: rtTex },
      },
    }),
  );
  root.add(m1, m2);

  const collected = collectTexturesFromObject(root);
  assert.equal(collected.length, 2);
  assert.ok(collected.includes(texA));
  assert.ok(collected.includes(texB));
  assert.ok(!collected.includes(rtTex));
});

test('runShaderWarmupSequence warms lit shaders, textures, planar mirrors, cel post-process, and flushes GPU in order', async () => {
  const calls: string[] = [];
  const emittedStages: ShaderWarmupStageId[] = [];
  const emittedPcts: number[] = [];

  const tex = new THREE.Texture({ width: 64, height: 64 } as unknown as HTMLImageElement);
  const scene = new THREE.Scene();
  scene.add(
    new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshLambertMaterial({ map: tex }),
    ),
  );
  const camera = new THREE.PerspectiveCamera(53, 16 / 9, 0.04, 45);
  const dustMotes = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial());

  const fakeRenderer = {
    shadowMap: { needsUpdate: false },
    compileAsync: async () => {
      calls.push('compileAsync');
      return scene;
    },
    compile: () => {
      calls.push('compile');
    },
    initTexture: () => {
      calls.push('initTexture');
    },
    getContext: () => ({
      flush: () => {
        calls.push('gl.flush');
      },
    }),
  } as unknown as THREE.WebGLRenderer;

  await runShaderWarmupSequence({
    renderer: fakeRenderer,
    scene,
    camera,
    postProcess: {
      warmUp: async () => {
        calls.push('postProcess.warmUp');
      },
    },
    planarMirrors: {
      warmUp: async () => {
        calls.push('planarMirrors.warmUp');
      },
    },
    meshEntries: [],
    dustMotes,
    isSoftwareGl: false,
    isDisposed: () => false,
    startPct: 90,
    endPct: 99,
    onStageProgress: (pct, _label, stageId) => {
      emittedPcts.push(pct);
      emittedStages.push(stageId);
    },
  });

  assert.equal(fakeRenderer.shadowMap.needsUpdate, true);
  assert.deepEqual(calls, [
    'compileAsync',
    'initTexture',
    'planarMirrors.warmUp',
    'postProcess.warmUp',
    'gl.flush',
  ]);
  assert.equal(emittedStages[0], 'lit-shaders');
  assert.ok(emittedStages.includes('planar-mirrors'));
  assert.ok(emittedStages.includes('cel-outline-post'));
  assert.equal(emittedPcts[0], 90);
  assert.equal(emittedPcts[emittedPcts.length - 1], 99);
});

test('runShaderWarmupSequence aborts cleanly when controller is disposed mid-sequence', async () => {
  let disposed = false;
  let postWarmCalled = false;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(53, 16 / 9, 0.04, 45);
  const dustMotes = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial());

  const fakeRenderer = {
    shadowMap: { needsUpdate: false },
    compileAsync: async () => {
      disposed = true;
      return scene;
    },
    compile: () => undefined,
    initTexture: () => undefined,
    getContext: () => ({ flush: () => undefined }),
  } as unknown as THREE.WebGLRenderer;

  await runShaderWarmupSequence({
    renderer: fakeRenderer,
    scene,
    camera,
    postProcess: {
      warmUp: async () => {
        postWarmCalled = true;
      },
    },
    planarMirrors: {
      warmUp: async () => undefined,
    },
    meshEntries: [],
    dustMotes,
    isSoftwareGl: false,
    isDisposed: () => disposed,
  });

  assert.equal(postWarmCalled, false);
});
