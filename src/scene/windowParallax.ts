import * as THREE from 'three';

export interface WindowParallaxController {
  group: THREE.Group;
  dispose: () => void;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function createFarSkyAndMountainsTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 1536;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // 1. Rich anime golden-hour / afternoon sky gradient
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h * 0.78);
    skyGrad.addColorStop(0.0, '#4a8fe7');
    skyGrad.addColorStop(0.28, '#73b3f4');
    skyGrad.addColorStop(0.56, '#a9d7fb');
    skyGrad.addColorStop(0.8, '#ffe7d4');
    skyGrad.addColorStop(1.0, '#ffd4c4');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);

    // 2. Warm atmospheric sun bloom in upper-left sky
    const sunX = w * 0.32;
    const sunY = h * 0.24;
    const sunGlow = ctx.createRadialGradient(sunX, sunY, 15, sunX, sunY, 420);
    sunGlow.addColorStop(0.0, 'rgba(255, 253, 240, 0.96)');
    sunGlow.addColorStop(0.18, 'rgba(255, 242, 210, 0.65)');
    sunGlow.addColorStop(0.5, 'rgba(255, 224, 195, 0.24)');
    sunGlow.addColorStop(1.0, 'rgba(255, 215, 190, 0.0)');
    ctx.fillStyle = sunGlow;
    ctx.fillRect(0, 0, w, h);

    // 3. High-altitude wispy cirrus streaks
    ctx.strokeStyle = 'rgba(255, 250, 245, 0.42)';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    const streaks = [
      [180, 140, 420, 128],
      [350, 162, 620, 152],
      [880, 115, 1190, 130],
      [1040, 145, 1340, 156],
    ];
    for (const [x1, y1, x2, y2] of streaks) {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo((x1 + x2) * 0.5, y1 - 8, x2, y2);
      ctx.stroke();
    }

    // 4. Layered Makoto Shinkai-style cumulus cloud banks
    const drawCumulusBank = (
      cx: number,
      cy: number,
      scale: number,
      shadowCol: string,
      midCol: string,
      highlightCol: string,
    ) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(scale, scale);

      const puffs: Array<[number, number, number]> = [
        [-115, 24, 46],
        [-70, 8, 62],
        [-15, -14, 78],
        [45, -8, 68],
        [98, 12, 54],
        [138, 28, 38],
      ];

      // Deep lavender-blue cloud base shadow
      ctx.fillStyle = shadowCol;
      ctx.beginPath();
      for (const [px, py, pr] of puffs) {
        ctx.arc(px + 6, py + 14, pr, 0, Math.PI * 2);
      }
      ctx.fill();

      // Soft warm mid-tone body
      ctx.fillStyle = midCol;
      ctx.beginPath();
      for (const [px, py, pr] of puffs) {
        ctx.arc(px + 2, py + 5, pr * 0.96, 0, Math.PI * 2);
      }
      ctx.fill();

      // Sunlit cream-white top puffs
      ctx.fillStyle = highlightCol;
      ctx.beginPath();
      for (const [px, py, pr] of puffs) {
        ctx.arc(px - 4, py - 4, pr * 0.86, 0, Math.PI * 2);
      }
      ctx.fill();

      ctx.restore();
    };

    drawCumulusBank(290, 315, 1.25, '#c4cce6', '#efe9f2', '#fffdf9');
    drawCumulusBank(840, 255, 1.55, '#c0cae4', '#eee8f2', '#fffdf9');
    drawCumulusBank(1290, 335, 1.15, '#c6cee8', '#f0eaf4', '#fffdf9');

    // 5. Far mountain range with atmospheric haze
    ctx.fillStyle = '#8ea8cf';
    ctx.beginPath();
    ctx.moveTo(0, 650);
    ctx.lineTo(160, 545);
    ctx.lineTo(340, 590);
    ctx.lineTo(560, 485);
    ctx.lineTo(780, 575);
    ctx.lineTo(1030, 495);
    ctx.lineTo(1260, 565);
    ctx.lineTo(1430, 515);
    ctx.lineTo(w, 555);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    // Closer mountain ridge with sunlit western slopes
    ctx.fillStyle = '#7591bc';
    ctx.beginPath();
    ctx.moveTo(0, 685);
    ctx.lineTo(230, 595);
    ctx.lineTo(450, 640);
    ctx.lineTo(695, 555);
    ctx.lineTo(920, 625);
    ctx.lineTo(1175, 560);
    ctx.lineTo(1390, 615);
    ctx.lineTo(w, 585);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    // Soft horizon mist blending mountains into the mid-ground city
    const mistGrad = ctx.createLinearGradient(0, 580, 0, 760);
    mistGrad.addColorStop(0.0, 'rgba(255, 236, 226, 0.0)');
    mistGrad.addColorStop(0.65, 'rgba(255, 236, 226, 0.55)');
    mistGrad.addColorStop(1.0, 'rgba(245, 224, 218, 0.85)');
    ctx.fillStyle = mistGrad;
    ctx.fillRect(0, 580, w, 200);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createMidCityLayerTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 1536;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, w, h);

    // 1. Distant high-rise skyline (transparent sky above y ~ 430)
    const highRises: Array<{
      x: number;
      y: number;
      bw: number;
      col: string;
      sideCol: string;
      winCol: string;
    }> = [
      { x: 40, y: 470, bw: 92, col: '#7d93b8', sideCol: '#697fa4', winCol: 'rgba(255,245,230,0.45)' },
      { x: 148, y: 425, bw: 110, col: '#7389ae', sideCol: '#5f759a', winCol: 'rgba(255,245,230,0.42)' },
      { x: 275, y: 490, bw: 86, col: '#859bc0', sideCol: '#7086ab', winCol: 'rgba(255,245,230,0.38)' },
      { x: 380, y: 405, bw: 122, col: '#6d83a8', sideCol: '#5a7095', winCol: 'rgba(255,245,230,0.48)' },
      { x: 520, y: 458, bw: 96, col: '#7c92b7', sideCol: '#677da2', winCol: 'rgba(255,245,230,0.4)' },
      { x: 635, y: 388, bw: 130, col: '#697fa5', sideCol: '#566c92', winCol: 'rgba(255,245,230,0.5)' },
      { x: 785, y: 448, bw: 104, col: '#788eb3', sideCol: '#63799e', winCol: 'rgba(255,245,230,0.42)' },
      { x: 910, y: 418, bw: 116, col: '#7187ac', sideCol: '#5d7398', winCol: 'rgba(255,245,230,0.45)' },
      { x: 1045, y: 472, bw: 94, col: '#8197bc', sideCol: '#6b81a6', winCol: 'rgba(255,245,230,0.38)' },
      { x: 1160, y: 398, bw: 124, col: '#6b81a6', sideCol: '#576d92', winCol: 'rgba(255,245,230,0.48)' },
      { x: 1305, y: 452, bw: 102, col: '#798fb4', sideCol: '#647a9f', winCol: 'rgba(255,245,230,0.42)' },
      { x: 1420, y: 432, bw: 98, col: '#7389ae', sideCol: '#5f759a', winCol: 'rgba(255,245,230,0.42)' },
    ];

    for (const b of highRises) {
      // Main lit facade
      ctx.fillStyle = b.col;
      ctx.fillRect(b.x, b.y, b.bw, 780 - b.y);
      // 3D side depth face
      ctx.fillStyle = b.sideCol;
      ctx.fillRect(b.x + b.bw - 22, b.y, 22, 780 - b.y);
      // Rooftop mechanical penthouse
      ctx.fillStyle = b.sideCol;
      ctx.fillRect(b.x + 16, b.y - 14, b.bw - 38, 14);
      // Horizontal glass curtain-wall bands
      ctx.fillStyle = b.winCol;
      for (let wy = b.y + 18; wy < 690; wy += 24) {
        ctx.fillRect(b.x + 10, wy, b.bw - 38, 7);
      }
    }

    // 2. Mid-ground Japanese/urban residential apartment blocks with warm sunlit facades
    const apartments: Array<{
      x: number;
      y: number;
      bw: number;
      wall: string;
      side: string;
      roof: string;
      win: string;
    }> = [
      { x: 15, y: 560, bw: 215, wall: '#f3e7dc', side: '#d2c2b6', roof: '#b5635c', win: '#526c88' },
      { x: 250, y: 525, bw: 240, wall: '#e7edf4', side: '#c2cdd9', roof: '#516b86', win: '#48627d' },
      { x: 510, y: 575, bw: 210, wall: '#f6ebe0', side: '#d7c7ba', roof: '#c46f61', win: '#56708c' },
      { x: 740, y: 515, bw: 255, wall: '#eaeff5', side: '#c5d0dc', roof: '#56718c', win: '#49637e' },
      { x: 1015, y: 552, bw: 225, wall: '#f2e5da', side: '#d1c1b4', roof: '#b05f58', win: '#526c88' },
      { x: 1260, y: 530, bw: 245, wall: '#e8eef5', side: '#c3ceda', roof: '#536d88', win: '#4a647f' },
    ];

    for (const a of apartments) {
      const sideW = 34;
      // Front sunlit wall
      ctx.fillStyle = a.wall;
      ctx.fillRect(a.x, a.y, a.bw - sideW, h - a.y);
      // Shaded right perspective wall
      ctx.fillStyle = a.side;
      ctx.fillRect(a.x + a.bw - sideW, a.y, sideW, h - a.y);

      // Pitched / tiled roof overhang
      ctx.fillStyle = a.roof;
      ctx.beginPath();
      ctx.moveTo(a.x - 12, a.y + 4);
      ctx.lineTo(a.x + 16, a.y - 26);
      ctx.lineTo(a.x + a.bw - 12, a.y - 26);
      ctx.lineTo(a.x + a.bw + 10, a.y + 4);
      ctx.closePath();
      ctx.fill();

      // Roof water tank / solar unit detail
      ctx.fillStyle = '#9aa8b8';
      ctx.fillRect(a.x + 28, a.y - 42, 32, 16);

      // Windows & balconies on front facade
      const frontW = a.bw - sideW;
      const cols = 3;
      const padX = 20;
      const gapX = 16;
      const winW = Math.floor((frontW - padX * 2 - gapX * (cols - 1)) / cols);

      for (let wy = a.y + 28; wy < h - 60; wy += 64) {
        for (let c = 0; c < cols; c++) {
          const wx = a.x + padX + c * (winW + gapX);
          // Window frame & glass
          ctx.fillStyle = a.win;
          drawRoundedRect(ctx, wx, wy, winW, 36, 3);
          ctx.fill();
          // Sky reflection highlight on glass
          ctx.fillStyle = 'rgba(220, 240, 255, 0.42)';
          ctx.fillRect(wx + 3, wy + 3, winW * 0.38, 30);
          // Center mullion
          ctx.fillStyle = 'rgba(40, 55, 72, 0.65)';
          ctx.fillRect(wx + winW * 0.5 - 1, wy, 2, 36);
        }
        // Concrete balcony parapet slab below each floor
        ctx.fillStyle = 'rgba(255, 252, 248, 0.85)';
        ctx.fillRect(a.x + 10, wy + 38, frontW - 20, 10);
        ctx.fillStyle = 'rgba(110, 122, 138, 0.35)';
        ctx.fillRect(a.x + 10, wy + 48, frontW - 20, 4);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createNearFoliageAndPolesTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 1536;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, w, h);

    // 1. Lush foreground street tree canopies along the lower third (y ~ 720..1024)
    const drawLayeredCanopy = (
      tx: number,
      ty: number,
      r: number,
      deepCol: string,
      midCol: string,
      sunCol: string,
    ) => {
      // Deep shadow foliage
      ctx.fillStyle = deepCol;
      ctx.beginPath();
      ctx.arc(tx, ty + 14, r, 0, Math.PI * 2);
      ctx.arc(tx - r * 0.68, ty + r * 0.24, r * 0.82, 0, Math.PI * 2);
      ctx.arc(tx + r * 0.68, ty + r * 0.24, r * 0.82, 0, Math.PI * 2);
      ctx.fill();

      // Mid-tone leaf clusters
      ctx.fillStyle = midCol;
      ctx.beginPath();
      ctx.arc(tx - r * 0.08, ty - 2, r * 0.88, 0, Math.PI * 2);
      ctx.arc(tx - r * 0.62, ty + r * 0.14, r * 0.72, 0, Math.PI * 2);
      ctx.arc(tx + r * 0.56, ty + r * 0.12, r * 0.72, 0, Math.PI * 2);
      ctx.fill();

      // Sunlit upper-left leaf highlights
      ctx.fillStyle = sunCol;
      ctx.beginPath();
      ctx.arc(tx - r * 0.22, ty - r * 0.22, r * 0.62, 0, Math.PI * 2);
      ctx.arc(tx + r * 0.34, ty - r * 0.1, r * 0.48, 0, Math.PI * 2);
      ctx.arc(tx - r * 0.64, ty - r * 0.02, r * 0.44, 0, Math.PI * 2);
      ctx.fill();
    };

    drawLayeredCanopy(130, 815, 135, '#2f5e48', '#468462', '#6eb382');
    drawLayeredCanopy(410, 845, 145, '#2b5742', '#3f7a5a', '#64a878');
    drawLayeredCanopy(720, 795, 155, '#31624b', '#4a8a67', '#74ba88');
    drawLayeredCanopy(1045, 835, 140, '#2c5944', '#427e5d', '#68ad7c');
    drawLayeredCanopy(1365, 800, 150, '#2f5e48', '#468462', '#6eb382');

    // Bottom foliage skirt
    ctx.fillStyle = '#28523e';
    ctx.fillRect(0, 900, w, h - 900);

    // 2. Foreground Japanese utility pole & transformer on the right side (strong parallax cue!)
    const poleX = 1085;
    // Pole shadow & sunlit side
    ctx.fillStyle = '#3d4957';
    ctx.fillRect(poleX, 240, 18, 720);
    ctx.fillStyle = '#5c6b7d';
    ctx.fillRect(poleX, 240, 7, 720);

    // Crossarms & ceramic insulators
    ctx.fillStyle = '#36414e';
    ctx.fillRect(poleX - 58, 282, 134, 10);
    ctx.fillRect(poleX - 46, 326, 110, 9);

    ctx.fillStyle = '#dce6f0';
    for (const ix of [poleX - 48, poleX - 18, poleX + 26, poleX + 58]) {
      ctx.fillRect(ix, 272, 8, 10);
    }
    for (const ix of [poleX - 36, poleX + 38]) {
      ctx.fillRect(ix, 317, 7, 9);
    }

    // Pole-mounted cylindrical transformer bucket
    ctx.fillStyle = '#4c5968';
    drawRoundedRect(ctx, poleX + 22, 358, 34, 58, 6);
    ctx.fill();
    ctx.fillStyle = '#687788';
    ctx.fillRect(poleX + 26, 362, 10, 50);

    // Swaying overhead power cables spanning across the window view
    ctx.strokeStyle = 'rgba(44, 54, 66, 0.78)';
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    ctx.moveTo(0, 355);
    ctx.quadraticCurveTo(540, 425, poleX - 44, 276);
    ctx.moveTo(0, 382);
    ctx.quadraticCurveTo(540, 452, poleX + 58, 276);
    ctx.moveTo(0, 415);
    ctx.quadraticCurveTo(540, 480, poleX - 32, 320);

    ctx.moveTo(poleX + 58, 276);
    ctx.quadraticCurveTo(1310, 325, w, 295);
    ctx.moveTo(poleX + 38, 320);
    ctx.quadraticCurveTo(1310, 362, w, 338);
    ctx.stroke();

    // Distant birds silhouette in upper sky
    ctx.strokeStyle = 'rgba(58, 76, 98, 0.65)';
    ctx.lineWidth = 2.4;
    const birds = [
      [510, 215, 11],
      [538, 198, 9],
      [562, 218, 8],
    ];
    for (const [bx, by, bs] of birds) {
      ctx.beginPath();
      ctx.moveTo(bx - bs, by + 3);
      ctx.quadraticCurveTo(bx - bs * 0.4, by - bs * 0.6, bx, by);
      ctx.quadraticCurveTo(bx + bs * 0.4, by - bs * 0.6, bx + bs, by + 3);
      ctx.stroke();
    }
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
    topGlow.addColorStop(0.0, 'rgba(255, 248, 235, 0.22)');
    topGlow.addColorStop(0.5, 'rgba(255, 250, 245, 0.04)');
    topGlow.addColorStop(1.0, 'rgba(235, 246, 255, 0.12)');
    ctx.fillStyle = topGlow;
    ctx.fillRect(0, 0, size, size);

    // Diagonal glass reflection streaks
    ctx.save();
    ctx.rotate(-0.62);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.fillRect(-120, 140, size * 1.8, 34);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.fillRect(-120, 192, size * 1.8, 14);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fillRect(-120, 390, size * 1.8, 22);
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
): WindowParallaxController {
  const group = new THREE.Group();
  group.name = 'window_parallax_exterior_group';

  const textures: THREE.Texture[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  // Hide or convert original flat window quad (mesh_264 at X = -2.8065, Y = 0.558..1.996, Z = -0.717..+0.722)
  // into a subtle translucent glass reflection plane so the multi-depth 3D exterior layers behind it shift with true parallax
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
      uvAttr.setXY(0, 0, 0);
      uvAttr.setXY(1, 1, 0);
      uvAttr.setXY(2, 0, 1);
      uvAttr.setXY(3, 1, 1);
      uvAttr.needsUpdate = true;
    }

    const glassMat = new THREE.MeshBasicMaterial({
      name: 'window_glass_sheen_mat',
      map: glassTex,
      transparent: true,
      opacity: 0.35,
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

  // 1. Far Sky, Sun, Clouds & Distant Mountain Ridge (placed 2.45m outside the window at X = -5.25)
  const farTex = createFarSkyAndMountainsTexture(Math.min(maxAniso, 8));
  textures.push(farTex);
  const farGeo = new THREE.PlaneGeometry(5.6, 3.75);
  geometries.push(farGeo);
  const farMat = new THREE.MeshBasicMaterial({
    name: 'window_parallax_far_sky',
    map: farTex,
    side: THREE.FrontSide,
    depthWrite: true,
  });
  materials.push(farMat);
  const farMesh = new THREE.Mesh(farGeo, farMat);
  farMesh.position.set(-5.25, winCenterY + 0.08, winCenterZ);
  farMesh.rotation.y = Math.PI / 2; // Faces +X into the bedroom
  group.add(farMesh);

  // 2. Mid-Ground Skyline & Sunlit Apartment Blocks (placed 1.35m outside the window at X = -4.15)
  const midTex = createMidCityLayerTexture(Math.min(maxAniso, 8));
  textures.push(midTex);
  const midGeo = new THREE.PlaneGeometry(4.1, 2.75);
  geometries.push(midGeo);
  const midMat = new THREE.MeshBasicMaterial({
    name: 'window_parallax_mid_city',
    map: midTex,
    transparent: true,
    alphaTest: 0.02,
    side: THREE.FrontSide,
    depthWrite: false,
  });
  materials.push(midMat);
  const midMesh = new THREE.Mesh(midGeo, midMat);
  midMesh.position.set(-4.15, winCenterY - 0.04, winCenterZ);
  midMesh.rotation.y = Math.PI / 2;
  group.add(midMesh);

  // 3. Near Foreground Tree Canopies & Utility Pole/Wires (placed 0.55m outside the window at X = -3.36)
  const nearTex = createNearFoliageAndPolesTexture(Math.min(maxAniso, 8));
  textures.push(nearTex);
  const nearGeo = new THREE.PlaneGeometry(2.85, 1.95);
  geometries.push(nearGeo);
  const nearMat = new THREE.MeshBasicMaterial({
    name: 'window_parallax_near_trees',
    map: nearTex,
    transparent: true,
    alphaTest: 0.02,
    side: THREE.FrontSide,
    depthWrite: false,
  });
  materials.push(nearMat);
  const nearMesh = new THREE.Mesh(nearGeo, nearMat);
  nearMesh.position.set(-3.36, winCenterY - 0.06, winCenterZ);
  nearMesh.rotation.y = Math.PI / 2;
  group.add(nearMesh);

  // 4. Exterior Diorama Side/Top/Bottom Enclosure Baffles so oblique viewing angles never leak the pink scene clear color
  const baffleMat = new THREE.MeshBasicMaterial({
    name: 'window_parallax_baffle_mat',
    color: new THREE.Color(0x73b3f4),
    side: THREE.DoubleSide,
  });
  materials.push(baffleMat);

  // Top sky baffle
  const topBaffleGeo = new THREE.PlaneGeometry(2.6, 5.6);
  geometries.push(topBaffleGeo);
  const topBaffle = new THREE.Mesh(topBaffleGeo, baffleMat);
  topBaffle.position.set(-4.0, winCenterY + 1.85, winCenterZ);
  topBaffle.rotation.x = Math.PI / 2;
  group.add(topBaffle);

  // Bottom foliage baffle
  const botBaffleMat = new THREE.MeshBasicMaterial({
    name: 'window_parallax_bottom_baffle_mat',
    color: new THREE.Color(0x28523e),
    side: THREE.DoubleSide,
  });
  materials.push(botBaffleMat);
  const botBaffleGeo = new THREE.PlaneGeometry(2.6, 5.6);
  geometries.push(botBaffleGeo);
  const botBaffle = new THREE.Mesh(botBaffleGeo, botBaffleMat);
  botBaffle.position.set(-4.0, winCenterY - 1.55, winCenterZ);
  botBaffle.rotation.x = -Math.PI / 2;
  group.add(botBaffle);

  // Left & Right side sky baffles
  const sideBaffleGeo = new THREE.PlaneGeometry(2.6, 3.75);
  geometries.push(sideBaffleGeo);
  const leftBaffle = new THREE.Mesh(sideBaffleGeo, baffleMat);
  leftBaffle.position.set(-4.0, winCenterY + 0.08, winCenterZ + 2.75);
  leftBaffle.rotation.y = Math.PI;
  group.add(leftBaffle);

  const rightBaffle = new THREE.Mesh(sideBaffleGeo, baffleMat);
  rightBaffle.position.set(-4.0, winCenterY + 0.08, winCenterZ - 2.75);
  group.add(rightBaffle);

  roomRoot.add(group);
  group.updateMatrixWorld(true);
  group.traverse((obj) => {
    obj.matrixAutoUpdate = false;
  });

  return {
    group,
    dispose() {
      roomRoot.remove(group);
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
