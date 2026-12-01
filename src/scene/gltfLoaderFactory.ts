import type * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/**
 * Creates a GLTFLoader configured with Three.js's bundled MeshoptDecoder so all
 * EXT_meshopt_compression GLB assets decode at near-native WASM speed.
 */
export function createGltfLoader(loadingManager?: THREE.LoadingManager): GLTFLoader {
  const loader = new GLTFLoader(loadingManager);
  loader.setMeshoptDecoder(MeshoptDecoder);
  return loader;
}
