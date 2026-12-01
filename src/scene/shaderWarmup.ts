import * as THREE from 'three';
import type { MeshNormalEntry } from '../types/scene';
import type { PlanarMirrorsController } from './planarMirrors';
import type { PostProcessPipeline } from './postProcess';

export type ShaderWarmupStageId =
  | 'lit-shaders'
  | 'gpu-textures'
  | 'cel-outline-post'
  | 'planar-mirrors'
  | 'gpu-flush';

export interface ShaderWarmupStageMeta {
  id: ShaderWarmupStageId;
  label: string;
}

export const SHADER_WARMUP_STAGES: readonly ShaderWarmupStageMeta[] = [
  { id: 'lit-shaders', label: 'Compiling scene & lighting shaders...' },
  { id: 'gpu-textures', label: 'Uploading room textures to GPU...' },
  { id: 'planar-mirrors', label: 'Warming up planar mirror shaders...' },
  { id: 'cel-outline-post', label: 'Warming up cel-shading & outline shaders...' },
  { id: 'gpu-flush', label: 'Finalizing GPU pipeline...' },
] as const;

export function computeWarmupStageProgress(
  completedStages: number,
  totalStages: number,
  startPct: number,
  endPct: number,
): number {
  if (totalStages <= 0) return Math.round(endPct);
  const clamped = Math.max(0, Math.min(totalStages, completedStages));
  return Math.round(startPct + (clamped / totalStages) * (endPct - startPct));
}

function yieldToMain(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
      window.setTimeout(resolve, 0);
    } else {
      setTimeout(resolve, 0);
    }
  });
}

function waitAnimationFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

type RendererWithCompileAsync = THREE.WebGLRenderer & {
  compileAsync?: (
    obj: THREE.Object3D,
    cam: THREE.Camera,
    targetScene?: THREE.Scene,
  ) => Promise<THREE.Object3D>;
};

export async function compileObjectAsync(
  renderer: THREE.WebGLRenderer,
  object: THREE.Object3D,
  camera: THREE.Camera,
  targetScene?: THREE.Scene,
): Promise<void> {
  const rAny = renderer as RendererWithCompileAsync;
  if (typeof rAny.compileAsync === 'function') {
    try {
      await rAny.compileAsync(object, camera, targetScene);
      return;
    } catch {
      // Fall back to synchronous compile if KHR_parallel_shader_compile path fails
    }
  }
  renderer.compile(object, camera, targetScene);
}

const TEXTURE_MATERIAL_KEYS = [
  'map',
  'emissiveMap',
  'alphaMap',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'lightMap',
  'bumpMap',
  'envMap',
  'gradientMap',
] as const;

/**
 * Collects every unique uploaded-ready THREE.Texture referenced by materials
 * and ShaderMaterial uniforms under `root`.
 */
export function collectTexturesFromObject(root: THREE.Object3D): THREE.Texture[] {
  const unique = new Set<THREE.Texture>();

  const inspectMaterial = (mat: THREE.Material | null | undefined) => {
    if (!mat) return;
    const matRecord = mat as unknown as Record<string, unknown>;
    for (let i = 0; i < TEXTURE_MATERIAL_KEYS.length; i++) {
      const val = matRecord[TEXTURE_MATERIAL_KEYS[i]];
      if (val && (val as THREE.Texture).isTexture) {
        unique.add(val as THREE.Texture);
      }
    }
    const uniforms = (mat as THREE.ShaderMaterial).uniforms;
    if (uniforms && typeof uniforms === 'object') {
      const keys = Object.keys(uniforms);
      for (let i = 0; i < keys.length; i++) {
        const uVal = uniforms[keys[i]]?.value;
        if (uVal && (uVal as THREE.Texture).isTexture && !(uVal as { isRenderTargetTexture?: boolean }).isRenderTargetTexture) {
          unique.add(uVal as THREE.Texture);
        }
      }
    }
  };

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.material) return;
    if (Array.isArray(mesh.material)) {
      for (let i = 0; i < mesh.material.length; i++) {
        inspectMaterial(mesh.material[i]);
      }
    } else {
      inspectMaterial(mesh.material);
    }
  });

  return Array.from(unique);
}

export interface WarmUpObjectOptions {
  isSoftwareGl?: boolean;
  isDisposed?: () => boolean;
  shouldPause?: () => boolean;
  forceVisible?: boolean;
  enableLayer?: number;
  textureBatchSize?: number;
}

async function waitWhilePaused(
  shouldPause?: () => boolean,
  isDisposed?: () => boolean,
): Promise<void> {
  if (!shouldPause) return;
  let guard = 0;
  while (shouldPause() && !isDisposed?.() && guard < 120) {
    guard += 1;
    await new Promise<void>((resolve) => {
      if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
        window.setTimeout(resolve, 48);
      } else {
        setTimeout(resolve, 48);
      }
    });
  }
}

/**
 * Pre-uploads all textures and pre-compiles all shaders on a dynamically loaded
 * prop/rig (e.g., teacup, statue, phone, Explore avatar) off-frame so revealing
 * or looking at it causes zero frame drops.
 */
export async function warmUpObjectShadersAndTextures(
  renderer: THREE.WebGLRenderer,
  root: THREE.Object3D,
  camera: THREE.Camera,
  scene: THREE.Scene,
  opts: WarmUpObjectOptions = {},
): Promise<void> {
  const {
    isSoftwareGl = false,
    isDisposed,
    shouldPause,
    forceVisible = false,
    enableLayer,
    textureBatchSize = 6,
  } = opts;
  if (isDisposed?.()) return;

  await waitWhilePaused(shouldPause, isDisposed);
  if (isDisposed?.()) return;

  const textures = collectTexturesFromObject(root);
  const canInitTexture = typeof renderer.initTexture === 'function';
  if (canInitTexture && textures.length > 0) {
    for (let i = 0; i < textures.length; i++) {
      if (isDisposed?.()) return;
      await waitWhilePaused(shouldPause, isDisposed);
      if (isDisposed?.()) return;
      const tex = textures[i];
      // Skip textures whose backing image has not finished decoding yet
      const img = tex.image as { width?: number; height?: number; complete?: boolean } | undefined;
      if (img && ('width' in img ? (img.width ?? 0) > 0 : true)) {
        try {
          renderer.initTexture(tex);
        } catch {
          // Ignore incomplete or compressed textures that will upload on first bind
        }
      }
      if (textureBatchSize > 0 && (i + 1) % textureBatchSize === 0 && i + 1 < textures.length) {
        await yieldToMain();
      }
    }
  }

  if (isDisposed?.() || isSoftwareGl) return;
  await waitWhilePaused(shouldPause, isDisposed);
  if (isDisposed?.()) return;

  const wasVisible = root.visible;
  const hadLayer = enableLayer !== undefined ? camera.layers.isEnabled(enableLayer) : true;
  if (forceVisible) root.visible = true;
  if (enableLayer !== undefined) camera.layers.enable(enableLayer);

  try {
    await compileObjectAsync(renderer, root, camera, scene);
  } catch {
    // Never abort prop reveal if optional pre-compile fails on a constrained driver
  } finally {
    if (forceVisible && root.visible) {
      root.visible = wasVisible;
    }
    if (enableLayer !== undefined && !hadLayer) {
      camera.layers.disable(enableLayer);
    }
  }
}

export interface WarmUpObjectProgressiveOptions extends WarmUpObjectOptions {
  enableLayers?: readonly number[];
  yieldEveryPrograms?: number;
}

/**
 * Incrementally uploads textures and compiles each unique shader program variant on a loaded
 * multi-material / skinned rig (such as the Explore VRM avatar) 1 program at a time across yielded
 * frames so neither idle browsing nor active camera navigation drops frames.
 */
export async function warmUpObjectProgressive(
  renderer: THREE.WebGLRenderer,
  root: THREE.Object3D,
  camera: THREE.Camera,
  scene: THREE.Scene,
  opts: WarmUpObjectProgressiveOptions = {},
): Promise<void> {
  const {
    isSoftwareGl = false,
    isDisposed,
    shouldPause,
    enableLayers,
    textureBatchSize = 3,
    yieldEveryPrograms = 1,
  } = opts;
  if (isDisposed?.()) return;

  await waitWhilePaused(shouldPause, isDisposed);
  if (isDisposed?.()) return;

  // 1. Pre-upload textures in tiny micro-batches (works on both GPU and software WebGL)
  const textures = collectTexturesFromObject(root);
  if (typeof renderer.initTexture === 'function' && textures.length > 0) {
    for (let i = 0; i < textures.length; i++) {
      if (isDisposed?.()) return;
      await waitWhilePaused(shouldPause, isDisposed);
      if (isDisposed?.()) return;
      const tex = textures[i];
      const img = tex.image as { width?: number; height?: number } | undefined;
      if (img && ('width' in img ? (img.width ?? 0) > 0 : true)) {
        try {
          renderer.initTexture(tex);
        } catch {
          // Safe fallback to lazy upload on draw
        }
      }
      if (textureBatchSize > 0 && (i + 1) % textureBatchSize === 0 && i + 1 < textures.length) {
        await yieldToMain();
      }
    }
  }

  if (isDisposed?.() || isSoftwareGl) return;

  // 2. Collect unique leaf renderable shader signatures (1 representative per unique program)
  const repsBySignature = new Map<string, THREE.Object3D>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    if (!obj.visible) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const matKey = mats.map((m) => m?.uuid ?? 'none').join(',');
    const isSkinned = (mesh as THREE.SkinnedMesh).isSkinnedMesh ? 1 : 0;
    const hasMorphs = (mesh.morphTargetInfluences?.length ?? 0) > 0 ? 1 : 0;
    const sig = `${matKey}|s:${isSkinned}|m:${hasMorphs}|r:${mesh.receiveShadow ? 1 : 0}`;
    if (!repsBySignature.has(sig)) {
      repsBySignature.set(sig, obj);
    }
  });

  const reps = Array.from(repsBySignature.values());
  const prevLayersMask = camera.layers.mask;
  if (enableLayers && enableLayers.length > 0) {
    for (let i = 0; i < enableLayers.length; i++) {
      camera.layers.enable(enableLayers[i]);
    }
  }

  try {
    for (let i = 0; i < reps.length; i++) {
      if (isDisposed?.()) return;
      await waitWhilePaused(shouldPause, isDisposed);
      if (isDisposed?.()) return;
      try {
        await compileObjectAsync(renderer, reps[i], camera, scene);
      } catch {
        // Non-fatal fallback
      }
      if (yieldEveryPrograms > 0 && (i + 1) % yieldEveryPrograms === 0 && i + 1 < reps.length) {
        await waitAnimationFrame();
      }
    }
  } finally {
    camera.layers.mask = prevLayersMask;
  }
}

export interface SceneShaderWarmupOptions {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  postProcess: Pick<PostProcessPipeline, 'warmUp'>;
  planarMirrors: Pick<PlanarMirrorsController, 'warmUp'> | null;
  meshEntries: MeshNormalEntry[];
  dustMotes: THREE.Points;
  normalPassHidden?: ReadonlyArray<THREE.Object3D | null | undefined>;
  isSoftwareGl: boolean;
  isDisposed: () => boolean;
  startPct?: number;
  endPct?: number;
  onStageProgress?: (pct: number, label: string, stageId: ShaderWarmupStageId) => void;
}

/**
 * Full loading-state shader warm-up sequence:
 * 1. Compiles scene lighting, shadow map, and core material shaders
 * 2. Uploads all unique textures (including off-frustum meshes) to GPU VRAM
 * 3. Compiles & warms cel-shading view-space normal outline + 5 post-process passes
 * 4. Compiles & warms planar mirror reflection FBO + projective mirror shader
 * 5. Flushes GPU command queue and waits one frame before dismissing the loader
 */
export async function runShaderWarmupSequence(
  opts: SceneShaderWarmupOptions,
): Promise<void> {
  const {
    renderer,
    scene,
    camera,
    postProcess,
    planarMirrors,
    meshEntries,
    dustMotes,
    normalPassHidden,
    isSoftwareGl,
    isDisposed,
    startPct = 90,
    endPct = 99,
    onStageProgress,
  } = opts;

  const totalStages = SHADER_WARMUP_STAGES.length;
  const emitStage = (stageIndex: number) => {
    const meta = SHADER_WARMUP_STAGES[stageIndex];
    if (!meta || isDisposed()) return;
    const pct = computeWarmupStageProgress(stageIndex, totalStages, startPct, endPct);
    onStageProgress?.(pct, meta.label, meta.id);
  };

  // Stage 1: Core lit scene & static shadow shaders
  if (isDisposed()) return;
  emitStage(0);
  if (!isSoftwareGl) {
    renderer.shadowMap.needsUpdate = true;
    await compileObjectAsync(renderer, scene, camera);
  }
  await yieldToMain();
  if (isDisposed()) return;

  // Stage 2: Pre-upload every core scene texture to VRAM (including off-frustum monitor/piano/wardrobe)
  emitStage(1);
  if (!isSoftwareGl && typeof renderer.initTexture === 'function') {
    const sceneTextures = collectTexturesFromObject(scene);
    for (let i = 0; i < sceneTextures.length; i++) {
      if (isDisposed()) return;
      const tex = sceneTextures[i];
      const img = tex.image as { width?: number; height?: number } | undefined;
      if (img && ('width' in img ? (img.width ?? 0) > 0 : true)) {
        try {
          renderer.initTexture(tex);
        } catch {
          // Safe fallback to lazy upload on draw
        }
      }
      if ((i + 1) % 6 === 0 && i + 1 < sceneTextures.length) {
        await yieldToMain();
      }
    }
  }
  await yieldToMain();
  if (isDisposed()) return;

  // Stage 3: Planar mirror shader + oblique-clipped reflection FBO (even when mirror is outside default frustum)
  // Warmed before colorRT so pm.rt.texture is initialized before pm.mesh samples it during the un-culled warm-up pass.
  emitStage(2);
  if (planarMirrors) {
    try {
      await planarMirrors.warmUp(renderer, scene, camera);
    } catch {
      // Non-fatal; planarMirrors.render() will run when mirror enters view
    }
  }
  await yieldToMain();
  if (isDisposed()) return;

  // Stage 4: Cel-shading normal-outline pass + all 5 post-process passes (SSAO, bilateral blur, bloom, ink outlines)
  emitStage(3);
  try {
    await postProcess.warmUp(
      renderer,
      scene,
      camera,
      meshEntries,
      dustMotes,
      normalPassHidden,
    );
  } catch {
    // Non-fatal; renderScene() will still execute cleanly
  }
  await yieldToMain();
  if (isDisposed()) return;

  // Stage 5: Flush GPU driver compilation queue and let 1 frame settle before dismissing loader
  emitStage(4);
  if (!isSoftwareGl) {
    try {
      const gl = renderer.getContext();
      gl?.flush();
    } catch {
      // Ignore context flush errors
    }
    await waitAnimationFrame();
  }
  if (isDisposed()) return;
  onStageProgress?.(
    computeWarmupStageProgress(totalStages, totalStages, startPct, endPct),
    SHADER_WARMUP_STAGES[totalStages - 1].label,
    'gpu-flush',
  );
}
