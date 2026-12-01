import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export interface WindowParallaxController {
  group: THREE.Group;
  dispose: () => void;
}

const WINDOW_SCENERY_URL = '/assets/window-scenery.webp?v=1';

function createFallbackSkyTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 64;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, '#6aa9df');
    grad.addColorStop(0.45, '#b6d9f2');
    grad.addColorStop(0.62, '#ffe8cd');
    grad.addColorStop(0.8, '#7ab8c4');
    grad.addColorStop(1.0, '#36583e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createWindowGlassSheenTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, size, size);

    // Subtle warm sunlight bloom around upper glass
    const topGlow = ctx.createLinearGradient(0, 0, 0, size);
    topGlow.addColorStop(0.0, 'rgba(255, 248, 235, 0.18)');
    topGlow.addColorStop(0.5, 'rgba(255, 250, 245, 0.03)');
    topGlow.addColorStop(1.0, 'rgba(235, 246, 255, 0.09)');
    ctx.fillStyle = topGlow;
    ctx.fillRect(0, 0, size, size);

    // Diagonal glass reflection streaks
    ctx.save();
    ctx.rotate(-0.62);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.13)';
    ctx.fillRect(-120, 140, size * 1.8, 30);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.fillRect(-120, 192, size * 1.8, 12);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.fillRect(-120, 390, size * 1.8, 20);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createWindowParallaxView(
  roomRoot: THREE.Object3D,
  windowPlaneMesh: THREE.Mesh | null,
  maxAniso: number,
  onTextureLoaded?: () => void,
  loadingManager?: THREE.LoadingManager,
): WindowParallaxController {
  const group = new THREE.Group();
  group.name = 'window_parallax_exterior_group';

  const textures: THREE.Texture[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  let disposed = false;

  // Convert the original flat window quad (mesh_264 at X = -2.8065, Y = 0.558..1.996, Z = -0.717..+0.722)
  // into a subtle translucent glass reflection plane so the exterior scenery behind it shifts with true parallax
  const glassTex = createWindowGlassSheenTexture(Math.min(maxAniso, 8));
  textures.push(glassTex);

  if (windowPlaneMesh) {
    windowPlaneMesh.visible = true;
    windowPlaneMesh.castShadow = false;
    windowPlaneMesh.receiveShadow = false;

    const posAttr = windowPlaneMesh.geometry?.attributes?.position as
      | THREE.BufferAttribute
      | undefined;
    const uvAttr = windowPlaneMesh.geometry?.attributes?.uv as
      | THREE.BufferAttribute
      | undefined;
    if (posAttr && uvAttr && posAttr.count === 4) {
      const floatUv = new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2);
      windowPlaneMesh.geometry.setAttribute('uv', floatUv);
    }

    const glassMat = new THREE.MeshBasicMaterial({
      name: 'window_glass_sheen_mat',
      map: glassTex,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    materials.push(glassMat);
    windowPlaneMesh.material = glassMat;
  }

  // Center of window opening in roomRoot space:
  // Window opening spans Y: 0.56 .. 2.00 (center Y = 1.28), Z: -0.72 .. +0.72 (center Z = 0.00), X = -2.81
  const winCenterY = 1.28;
  const winCenterZ = 0.0;

  // Wide panoramic scenic backdrop placed 1.44m outside the window at X = -4.25
  // 8.8m x 3.8m (~2.32:1) fills the window horizontally and covers steep oblique angles without clipping
  const sceneryGeo = new THREE.PlaneGeometry(8.8, 3.8);
  geometries.push(sceneryGeo);

  const cachedSceneryImg = THREE.Cache.get(WINDOW_SCENERY_URL) as HTMLImageElement | undefined;
  let initialSceneryTex: THREE.Texture;
  let fallbackTex: THREE.CanvasTexture | null = null;
  if (
    cachedSceneryImg &&
    typeof cachedSceneryImg.naturalWidth === 'number' &&
    cachedSceneryImg.naturalWidth > 0
  ) {
    initialSceneryTex = new THREE.Texture(cachedSceneryImg);
    initialSceneryTex.colorSpace = THREE.SRGBColorSpace;
    initialSceneryTex.anisotropy = Math.min(maxAniso, 8);
    initialSceneryTex.minFilter = THREE.LinearMipmapLinearFilter;
    initialSceneryTex.magFilter = THREE.LinearFilter;
    initialSceneryTex.generateMipmaps = true;
    initialSceneryTex.needsUpdate = true;
    textures.push(initialSceneryTex);
  } else {
    fallbackTex = createFallbackSkyTexture(Math.min(maxAniso, 8));
    initialSceneryTex = fallbackTex;
    textures.push(fallbackTex);
  }

  const sceneryMat = new THREE.MeshBasicMaterial({
    name: 'window_exterior_scenery_mat',
    map: initialSceneryTex,
    side: THREE.FrontSide,
    depthWrite: true,
  });
  materials.push(sceneryMat);

  const sceneryMesh = new THREE.Mesh(sceneryGeo, sceneryMat);
  sceneryMesh.position.set(-4.25, winCenterY - 0.04, winCenterZ);
  sceneryMesh.rotation.y = Math.PI / 2; // Faces +X into the bedroom
  group.add(sceneryMesh);

  if (fallbackTex) {
    const texLoader = new THREE.TextureLoader(loadingManager);
    texLoader.load(
      WINDOW_SCENERY_URL,
      (loadedTex) => {
        if (disposed) {
          loadedTex.dispose();
          return;
        }
        loadedTex.colorSpace = THREE.SRGBColorSpace;
        loadedTex.anisotropy = Math.min(maxAniso, 8);
        loadedTex.minFilter = THREE.LinearMipmapLinearFilter;
        loadedTex.magFilter = THREE.LinearFilter;
        loadedTex.generateMipmaps = true;
        textures.push(loadedTex);

        sceneryMat.map = loadedTex;
        sceneryMat.needsUpdate = true;
        fallbackTex?.dispose();
        onTextureLoaded?.();
      },
      undefined,
      () => {
        // Keep the warm gradient fallback texture if offline
      },
    );
  }

  // Exterior enclosure baffles strictly outside the bay-window frame (X = -4.26 .. -2.82, well clear of the -2.38 room wall & pitched ceiling)
  const baffleWidth = 1.44;
  const baffleCenterX = -3.54;

  const topSkyBaffleMat = new THREE.MeshBasicMaterial({
    name: 'window_parallax_baffle_mat',
    color: new THREE.Color(0x8ec3eb),
    side: THREE.DoubleSide,
  });
  materials.push(topSkyBaffleMat);

  const topBaffleGeo = new THREE.PlaneGeometry(baffleWidth, 8.8);
  topBaffleGeo.rotateX(Math.PI / 2);
  topBaffleGeo.translate(baffleCenterX, winCenterY + 1.86, winCenterZ);

  const leftBaffleGeo = new THREE.PlaneGeometry(baffleWidth, 3.8);
  leftBaffleGeo.rotateY(Math.PI);
  leftBaffleGeo.translate(baffleCenterX, winCenterY - 0.04, winCenterZ + 4.35);

  const rightBaffleGeo = new THREE.PlaneGeometry(baffleWidth, 3.8);
  rightBaffleGeo.translate(baffleCenterX, winCenterY - 0.04, winCenterZ - 4.35);

  const mergedSkyBaffleGeo = mergeGeometries([topBaffleGeo, leftBaffleGeo, rightBaffleGeo], false);
  topBaffleGeo.dispose();
  leftBaffleGeo.dispose();
  rightBaffleGeo.dispose();
  if (mergedSkyBaffleGeo) {
    geometries.push(mergedSkyBaffleGeo);
    const skyBafflesMesh = new THREE.Mesh(mergedSkyBaffleGeo, topSkyBaffleMat);
    group.add(skyBafflesMesh);
  }

  const botBaffleMat = new THREE.MeshBasicMaterial({
    name: 'window_parallax_bottom_baffle_mat',
    color: new THREE.Color(0x2d4a36),
    side: THREE.DoubleSide,
  });
  materials.push(botBaffleMat);
  const botBaffleGeo = new THREE.PlaneGeometry(baffleWidth, 8.8);
  geometries.push(botBaffleGeo);
  const botBaffle = new THREE.Mesh(botBaffleGeo, botBaffleMat);
  botBaffle.position.set(baffleCenterX, winCenterY - 1.94, winCenterZ);
  botBaffle.rotation.x = -Math.PI / 2;
  group.add(botBaffle);

  roomRoot.add(group);
  group.updateMatrixWorld(true);
  group.traverse((obj) => {
    obj.matrixAutoUpdate = false;
  });

  return {
    group,
    dispose() {
      disposed = true;
      roomRoot.remove(group);
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
