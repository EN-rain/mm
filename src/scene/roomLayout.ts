import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export type LayoutObstacle =
  | { kind?: 'box'; minX: number; maxX: number; minZ: number; maxZ: number }
  | { kind: 'circle'; cx: number; cz: number; r: number };

export interface RoomLayoutResult {
  monitorTransform: THREE.Matrix4;
  vanityMirrorTransform: THREE.Matrix4;
  /** Exact furniture obstacle footprints in roomRoot-local XZ coordinates (add roomRoot.position.x/z for world space). */
  localObstacles: LayoutObstacle[];
  /** Explore spawn point in roomRoot-local XZ coordinates. */
  localSpawnX: number;
  localSpawnZ: number;
  spawnYaw: number;
  /** Newly added seamless wall-patch meshes to register in the normal-outline pass. */
  addedWallMeshes: THREE.Mesh[];
}

function moveCluster(
  roomRoot: THREE.Object3D,
  names: string[],
  pivotX: number,
  pivotZ: number,
  targetX: number,
  targetZ: number,
  rotY: number,
): THREE.Matrix4 {
  const m = new THREE.Matrix4()
    .makeTranslation(targetX, 0, targetZ)
    .multiply(new THREE.Matrix4().makeRotationY(rotY))
    .multiply(new THREE.Matrix4().makeTranslation(-pivotX, 0, -pivotZ));

  for (let i = 0; i < names.length; i++) {
    const obj = roomRoot.getObjectByName(names[i]);
    if (!obj) continue;
    obj.updateMatrix();
    obj.matrix.premultiply(m);
    obj.matrix.decompose(obj.position, obj.quaternion, obj.scale);
  }
  return m;
}

/**
 * Rearranges Mita's bedroom to match the floor-plan blueprint (where Top = Window wall -X,
 * Bottom = Door wall +X, Left = +Z wall, Right = -Z wall):
 * - Top-Left corner: Bed (headboard against the top -X wall, extending down along the left +Z wall) + nightstand
 * - Bottom-Left corner: Wardrobe / closet against the left (+Z) wall right beside the Door
 * - Top-Center under Window: Desk (vanity / study table + mirror + lamp + vase) + Chair right in front of it
 * - Right wall (-Z) middle: Desk with PC (monitor, tower, keyboard, mouse, headphones, desk lamp, floor mat) + Swivel Chair
 * - Bottom-Right corner: Cabinet (white 2-door cabinet + plant + tall chest)
 * - Lower-Center: Floor desk (low reading table with the interactive hardcover book + round rug + armchair cushion seating)
 * - Open floor across the middle, plus a cozy reading / mirror / rolling-trolley accent zone
 */
export function applyRoomLayout(roomRoot: THREE.Object3D): RoomLayoutResult {
  // 0. HIDE REMOVED PROPS REQUESTED BY USER:
  const hiddenMeshNames = [
    // All picture frames (wall frames + shelf frame)
    'mesh_209',
    'mesh_210',
    'mesh_211',
    'mesh_212',
    'mesh_261',
    'mesh_262',
    // Neon moon wall light and its hanging wall cable
    'mesh_252',
    'mesh_228',
    // Foot-of-bed sofa/bench + fried-egg cushion + slippers under it
    'mesh_177',
    'mesh_329',
    'mesh_246',
    // Desk with a pitcher and a plant near the bed (replaced by the Wardrobe)
    'mesh_273',
    'mesh_238',
    'mesh_268',
    // Nightstand + lamp + alarm clock that was near the wardrobe (replaced by the trash can)
    'mesh_198',
    'mesh_200',
    'mesh_191',
    'mesh_321',
    'mesh_322',
    'mesh_323',
    'mesh_324',
    // Uniform skirt hanging beside the wardrobe
    'mesh_240',
    // Round chair/side-table with a lamp (and small floor box cluster next to it)
    'mesh_207',
    'mesh_192',
    'mesh_199',
    // White bin near the windows (pink trash can mesh_218 is placed near the wardrobe)
    'mesh_243',
    // Orphaned small wall shelf originally above the old PC desk on the -X wall
    'mesh_186',
    'mesh_226',
    // Wall shelf, books, and boombox objects below the clock on the +X wall
    'mesh_187',
    'mesh_178',
    'mesh_234',
    'mesh_235',
    'mesh_236',
    // Upper-left hanging wall cubby shelf and objects above the bed
    'mesh_181',
    'mesh_189',
    'mesh_263',
    // Wall clock and its hands on the +X wall
    'mesh_248',
    'mesh_247',
    'mesh_250',
    'mesh_356',
    // Star pillow and orange pillow on the bed, plus orange pillow on the sofa chair
    'mesh_223',
    'mesh_224',
    'mesh_225',
    // Floppy disk on the PC desk and the 3-tier rolling tray near the PC desk
    'mesh_227',
    'mesh_194',
    'mesh_201',
    'mesh_174',
    'mesh_239',
    // Headphones on the PC desk and makeup set on the vanity desk
    'mesh_231',
    'mesh_253',
    // All items inside the window balcony / windowsill recess (fan, flower pot, flowers, mini stool/book/juice-box cluster)
    'mesh_237',
    'mesh_245',
    'mesh_164',
    'mesh_219',
    // Second unused wall socket & plug (we add dedicated outlets & continuous cables for all electronics below)
    'mesh_255',
    'mesh_358',
    // Tall leaning bedroom floor mirror (big mirror)
    'mesh_185',
    // Both hanging ceiling pendant lamps
    'mesh_312',
    'mesh_206',
    // Removed vanity desk, stool, flower vase & flower (lamp mesh_193 relocated to top of 4-drawer cabinet mesh_242)
    'mesh_183',
    'mesh_289',
    'mesh_244',
    'mesh_270',
    // Old books, blue file holders & coral boxes inside the 2x2 wall cubby shelf (replaced by medkits & medicine)
    'mesh_188',
    'mesh_259',
  ];
  for (let i = 0; i < hiddenMeshNames.length; i++) {
    const obj = roomRoot.getObjectByName(hiddenMeshNames[i]);
    if (obj) obj.visible = false;
  }

  // Strip the original distorted cord component from the PC desk lamp (mesh_190) so we can
  // replace it below with a clean, properly routed continuous cable with zero desk/wall clipping.
  const vTmp = new THREE.Vector3();
  const pcLampMesh = roomRoot.getObjectByName('mesh_190') as THREE.Mesh | undefined;
  if (pcLampMesh?.geometry?.attributes?.position && pcLampMesh.geometry.index) {
    pcLampMesh.updateMatrix();
    const pos = pcLampMesh.geometry.attributes.position as THREE.BufferAttribute;
    const idxAttr = pcLampMesh.geometry.index;
    const vertCount = pos.count;

    // Seed BFS at the original cord endpoint (minimum roomRoot-local X in mesh_190)
    let seedVert = 0;
    let minRawX = Infinity;
    for (let i = 0; i < vertCount; i++) {
      vTmp.fromBufferAttribute(pos, i).applyMatrix4(pcLampMesh.matrix);
      if (vTmp.x < minRawX) {
        minRawX = vTmp.x;
        seedVert = i;
      }
    }

    // Only run BFS cord-strip if the original cord (minRawX ≈ -2.466 vs lamp-only ≈ -2.162) is still present
    if (minRawX < -2.3) {
      const adj: number[][] = Array.from({ length: vertCount }, () => []);
      for (let i = 0; i < idxAttr.count; i += 3) {
        const a = idxAttr.getX(i);
        const b = idxAttr.getX(i + 1);
        const c = idxAttr.getX(i + 2);
        adj[a].push(b, c);
        adj[b].push(a, c);
        adj[c].push(a, b);
      }

      const cordVerts = new Uint8Array(vertCount);
      const queue: number[] = [seedVert];
      cordVerts[seedVert] = 1;
      for (let head = 0; head < queue.length; head++) {
        const cur = queue[head];
        const nbs = adj[cur];
        for (let j = 0; j < nbs.length; j++) {
          const nb = nbs[j];
          if (!cordVerts[nb]) {
            cordVerts[nb] = 1;
            queue.push(nb);
          }
        }
      }

      const keptIndices: number[] = [];
      for (let i = 0; i < idxAttr.count; i += 3) {
        const a = idxAttr.getX(i);
        const b = idxAttr.getX(i + 1);
        const c = idxAttr.getX(i + 2);
        if (!cordVerts[a] && !cordVerts[b] && !cordVerts[c]) {
          keptIndices.push(a, b, c);
        }
      }
      pcLampMesh.geometry.setIndex(keptIndices);
      pcLampMesh.geometry.computeBoundingSphere();
    }
  }

  // 1. BED (Top-Left corner: headboard against the top -X wall, shifted to the left +Z wall)
  moveCluster(
    roomRoot,
    [
      'mesh_176', // bed frame, mattress & head pillows
    ],
    -1.44,
    0.0,
    -1.44,
    1.62,
    0,
  );
  // Keep striped bed rug inside the +Z wall boundary
  moveCluster(roomRoot, ['mesh_282'], -1.44, 0.0, -1.44, 1.24, 0);

  // 2. WARDROBE + TRASH CAN NEAR WARDROBE (Along the left +Z wall beside the bed)
  moveCluster(
    roomRoot,
    [
      'mesh_304', // wardrobe body
      'mesh_195', // right door
      'mesh_196', // left door
    ],
    -1.62,
    -2.4,
    0.45,
    2.395,
    Math.PI,
  );

  // Put the trash can (mesh_218) right beside the wardrobe where the removed nightstand was
  moveCluster(
    roomRoot,
    ['mesh_218'],
    -2.085,
    0.76,
    1.18,
    2.22,
    Math.PI / 2,
  );

  // 3. DESK / CABINET WITH A FLOWER POT ALIGNED DEAD-CENTER TO THE WINDOW (Z = 0.0 on the -X window wall)
  moveCluster(
    roomRoot,
    ['mesh_203'], // white 2-door cabinet centered under window
    1.8955,
    -2.32,
    -2.28,
    0.0,
    Math.PI / 2,
  );
  moveCluster(
    roomRoot,
    ['mesh_241', 'mesh_269'], // potted plant shifted to the right side of the cabinet top so the window statue is unobstructed
    1.8955,
    -2.32,
    -2.28,
    -0.27,
    Math.PI / 2,
  );

  // 4. SOFA CHAIR WITH ARMREST NEAR THE BED FACING THE WINDOW (-X wall)
  moveCluster(
    roomRoot,
    ['mesh_276'], // plush pink armchair (pillow mesh_225 removed)
    1.05,
    -1.98,
    -0.84,
    0.36,
    -Math.PI / 2,
  );

  // 5. DESK WITH PC + SWIVEL CHAIR + WALL OUTLET & CONTINUOUS CABLES (Right wall -Z)
  // Keep original wall outlet flush on the -Z wall (Z = -2.39) while setting the desk 4.2cm forward
  // (targetZ = -2.348) so cables drop cleanly behind the tabletop (Z = -2.346) in front of the wall rail (Z = -2.392).
  moveCluster(roomRoot, ['mesh_254'], -2.35, 1.61, -0.95, -2.39, -Math.PI / 2);

  const pcDeskZOffset = 0.042;
  const monitorTransform = moveCluster(
    roomRoot,
    [
      'mesh_221', // PC desk
      'mesh_230', // PC monitor
      'mesh_229', // keyboard
      'mesh_232', // mouse
      'mesh_231', // headphones
      'mesh_190', // articulated desk lamp
      'mesh_340', // PC tower, router & wall plug
      'mesh_208', // pink desk floor mat
      'mesh_180', // pink swivel PC chair
    ],
    -2.35,
    1.61,
    -0.95,
    -2.39 + pcDeskZOffset,
    -Math.PI / 2,
  );
  // Strip the white desktop UPS / power box sub-component on top of the PC desk (Y >= 0.65, X < -0.5)
  // from mesh_340 while keeping the floor PC tower (Y < 0.65) and the authentic right-side wall plug (X > -0.5)
  // seated flush inside the single PC-side wall outlet mesh_254.
  const pcTowerMesh = roomRoot.getObjectByName('mesh_340') as THREE.Mesh | undefined;
  if (pcTowerMesh?.geometry?.attributes?.position) {
    pcTowerMesh.updateMatrix();
    let pos340 = pcTowerMesh.geometry.attributes.position as THREE.BufferAttribute;
    if (!(pos340.array instanceof Float32Array) || pos340.normalized) {
      const f32 = new Float32Array(pos340.count * 3);
      for (let i = 0; i < pos340.count; i++) {
        vTmp.fromBufferAttribute(pos340, i);
        f32[i * 3] = vTmp.x;
        f32[i * 3 + 1] = vTmp.y;
        f32[i * 3 + 2] = vTmp.z;
      }
      pos340 = new THREE.Float32BufferAttribute(f32, 3);
      pcTowerMesh.geometry.setAttribute('position', pos340);
    }
    const inv340 = pcTowerMesh.matrix.clone().invert();
    let removedVerts: Uint8Array | null = null;
    for (let i = 0; i < pos340.count; i++) {
      vTmp.fromBufferAttribute(pos340, i).applyMatrix4(pcTowerMesh.matrix);
      if (vTmp.x > -0.5) {
        vTmp.z -= pcDeskZOffset;
        vTmp.applyMatrix4(inv340);
        pos340.setXYZ(i, vTmp.x, vTmp.y, vTmp.z);
      } else if (vTmp.y >= 0.65) {
        if (!removedVerts) removedVerts = new Uint8Array(pos340.count);
        removedVerts[i] = 1;
      }
    }
    pos340.needsUpdate = true;

    const idx340 = pcTowerMesh.geometry.index;
    if (idx340 && removedVerts) {
      const keptIdx: number[] = [];
      for (let i = 0; i < idx340.count; i += 3) {
        const a = idx340.getX(i);
        const b = idx340.getX(i + 1);
        const c = idx340.getX(i + 2);
        if (!removedVerts[a] && !removedVerts[b] && !removedVerts[c]) {
          keptIdx.push(a, b, c);
        }
      }
      pcTowerMesh.geometry.setIndex(keptIdx);
    }
    pcTowerMesh.geometry.computeBoundingSphere();
  }
  // Nudge the thin desk floor mat 3mm above the floorboards so it never z-fights at grazing angles
  const deskMatObj = roomRoot.getObjectByName('mesh_208');
  if (deskMatObj) deskMatObj.position.y += 0.003;

  // 6. 4-DRAWER CHEST + UPPER WALL CUBBY SHELF (Centered cleanly along -Z wall; filled with medical/first-aid props)
  const shelfNames = ['mesh_260', 'mesh_188', 'mesh_259'];
  moveCluster(roomRoot, shelfNames, 1.91, 2.4, 0.65, -2.39, Math.PI);
  for (let i = 0; i < shelfNames.length; i++) {
    const sObj = roomRoot.getObjectByName(shelfNames[i]);
    if (sObj) {
      sObj.position.y += 0.16;
      sObj.updateMatrix();
    }
  }
  moveCluster(roomRoot, ['mesh_242'], 0.29, 2.19, 0.65, -2.17, Math.PI);

  // 7. CABINET LAMP (mesh_193) — Relocated from removed vanity desk onto top of the 4-drawer cabinet (mesh_242)
  // mesh_193 raw base: centerX=-0.5740, minY=0.7490, centerZ=-2.2211 -> flush on mesh_242 top (Y=0.756)
  const lampObj = roomRoot.getObjectByName('mesh_193');
  if (lampObj) {
    lampObj.position.x += 0.65 - -0.574;
    lampObj.position.y += 0.756 - 0.749;
    lampObj.position.z += -2.18 - -2.2211;
    lampObj.updateMatrix();
  }

  // 7b. WALL MIRROR (mesh_184) — Centered on the +Z wall between the wardrobe (X=1.006) and door corner/switch (X=2.38..2.64),
  // un-tilted plumb vertical and seated flush against the +Z wall (Z=2.398) facing -Z into the bedroom.
  const mirrorPivot = new THREE.Vector3(-0.2103, 0.9717, -2.3375);
  const mirrorUntiltRad = Math.atan2(0.27763, 0.96069);
  const vanityMirrorTransform = new THREE.Matrix4()
    .makeTranslation(1.76, 1.18, 2.398)
    .multiply(new THREE.Matrix4().makeRotationY(Math.PI))
    .multiply(new THREE.Matrix4().makeRotationX(mirrorUntiltRad))
    .multiply(
      new THREE.Matrix4().makeTranslation(-mirrorPivot.x, -mirrorPivot.y, -mirrorPivot.z),
    );
  const mirrorObj = roomRoot.getObjectByName('mesh_184');
  if (mirrorObj) {
    mirrorObj.updateMatrix();
    mirrorObj.matrix.premultiply(vanityMirrorTransform);
    mirrorObj.matrix.decompose(mirrorObj.position, mirrorObj.quaternion, mirrorObj.scale);
  }

  // 8. FLOOR DESK / KOTATSU + MAT (Positioned near the wardrobe at X = 1.18, Z = 0.56 so its square mat stays >10cm clear of the bed rug mesh_282)
  moveCluster(
    roomRoot,
    ['mesh_274', 'mesh_286', 'mesh_159', 'mesh_265', 'mesh_266', 'mesh_267'],
    1.05,
    -0.02,
    1.18,
    0.56,
    0,
  );

  // 9. (Tall leaning floor mirror mesh_185 removed per user request)

  // 10. Seamlessly patch the North (-Z) wall cutout originally hidden behind the old wardrobe
  const addedWallMeshes: THREE.Mesh[] = [];
  const wallObj = roomRoot.getObjectByName('mesh_275') as THREE.Mesh | undefined;
  const wallMat = wallObj
    ? Array.isArray(wallObj.material)
      ? wallObj.material[0]
      : wallObj.material
    : null;
  if (wallMat) {
    // Upper purple wallpaper patch strictly above the chair rail (Y = 0.6283 .. 1.690)
    const patchGeo = new THREE.BufferGeometry();
    const positions = new Float32Array([
      -2.012, 0.6283, -2.404,
      -1.233, 0.6283, -2.404,
      -1.233, 1.690, -2.402,
      -2.012, 1.690, -2.402,
    ]);
    const normals = new Float32Array([
      0, 0, 1,
      0, 0, 1,
      0, 0, 1,
      0, 0, 1,
    ]);
    const uvs = new Float32Array([
      -1.0444, 0.2722,
      -0.6582, 0.2722,
      -0.6582, 0.7573,
      -1.0444, 0.7573,
    ]);
    patchGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    patchGeo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    patchGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    patchGeo.setIndex([0, 1, 2, 0, 2, 3]);
    patchGeo.computeBoundingSphere();

    const patchMesh = new THREE.Mesh(patchGeo, wallMat);
    patchMesh.name = 'north_wall_closet_patch';
    patchMesh.castShadow = false;
    patchMesh.receiveShadow = true;
    roomRoot.add(patchMesh);
    addedWallMeshes.push(patchMesh);
  }

  // Lower beige vertical ribbed wainscoting panel matching mesh_202 seamlessly across the old closet cutout
  const wainscotObj = roomRoot.getObjectByName('mesh_202') as THREE.Mesh | undefined;
  const wainscotMat = wainscotObj
    ? Array.isArray(wainscotObj.material)
      ? wainscotObj.material[0]
      : wainscotObj.material
    : null;
  if (wainscotMat) {
    const wainscotGeo = new THREE.BufferGeometry();
    const wPos = new Float32Array([
      -2.0091, 0.102, -2.3977,
      -1.2338, 0.102, -2.4052,
      -1.2338, 0.6283, -2.4041,
      -2.0091, 0.6283, -2.3965,
    ]);
    const wNorm = new Float32Array([
      0, 0, 1,
      0, 0, 1,
      0, 0, 1,
      0, 0, 1,
    ]);
    // Exact mesh_202 UV orientation (u runs vertically top-to-bottom, v repeats planks horizontally matching both edges)
    const wUv = new Float32Array([
      1.0488, -9.0313,
      1.0469, -7.375,
      -0.0479, -7.375,
      -0.0457, -9.0313,
    ]);
    wainscotGeo.setAttribute('position', new THREE.BufferAttribute(wPos, 3));
    wainscotGeo.setAttribute('normal', new THREE.BufferAttribute(wNorm, 3));
    wainscotGeo.setAttribute('uv', new THREE.BufferAttribute(wUv, 2));
    wainscotGeo.setIndex([0, 1, 2, 0, 2, 3]);
    wainscotGeo.computeBoundingSphere();

    const wainscotMesh = new THREE.Mesh(wainscotGeo, wainscotMat);
    wainscotMesh.name = 'north_wall_wainscot_patch';
    wainscotMesh.castShadow = false;
    wainscotMesh.receiveShadow = true;
    roomRoot.add(wainscotMesh);
    addedWallMeshes.push(wainscotMesh);
  }

  const trimObj = roomRoot.getObjectByName('mesh_320') as THREE.Mesh | undefined;
  const trimMat = trimObj
    ? Array.isArray(trimObj.material)
      ? trimObj.material[0]
      : trimObj.material
    : null;
  if (trimMat) {
    const remapTrimUv = (geo: THREE.BoxGeometry, u0: number, u1: number, v0: number, v1: number) => {
      const uv = geo.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) {
        const u = uv.getX(i);
        const v = uv.getY(i);
        uv.setXY(i, u0 + u * (u1 - u0), v0 + v * (v1 - v0));
      }
      uv.needsUpdate = true;
    };

    const spanW = 0.78;
    const midX = -1.622;

    const railGeo = new THREE.BoxGeometry(spanW, 0.046, 0.014);
    remapTrimUv(railGeo, 0.02, 0.97, 0.483, 0.548);
    const railMesh = new THREE.Mesh(railGeo, trimMat);
    railMesh.name = 'north_wall_rail_patch';
    railMesh.position.set(midX, 0.639, -2.398);
    railMesh.castShadow = false;
    railMesh.receiveShadow = true;
    roomRoot.add(railMesh);
    addedWallMeshes.push(railMesh);

    const baseGeo = new THREE.BoxGeometry(spanW, 0.108, 0.014);
    remapTrimUv(baseGeo, 0.02, 0.97, 0.267, 0.380);
    const baseMesh = new THREE.Mesh(baseGeo, trimMat);
    baseMesh.name = 'north_wall_baseboard_patch';
    baseMesh.position.set(midX, 0.091, -2.398);
    baseMesh.castShadow = false;
    baseMesh.receiveShadow = true;
    roomRoot.add(baseMesh);
    addedWallMeshes.push(baseMesh);
  }

  // 11. SINGLE PC-SIDE WALL OUTLET (mesh_254) + 3-SOCKET FLOOR POWER STRIP ON RIGHT SIDE OF PC DESK + COLLISION-FREE CABLES
  const pcTowerObj = roomRoot.getObjectByName('mesh_340') as THREE.Mesh | undefined;
  const cableMat =
    (pcTowerObj
      ? Array.isArray(pcTowerObj.material)
        ? pcTowerObj.material[0]
        : pcTowerObj.material
      : null) || new THREE.MeshLambertMaterial({ color: 0x261d2e });

  const cableAndPlugGeos: THREE.BufferGeometry[] = [];

  // 3-Socket Floor Extension Power Strip sitting flat on the floor (Y = 0.037) on the RIGHT side of the PC desk
  // (X = -0.16..+0.12, Z = -2.24, directly beneath the single right-side wall outlet mesh_254 at X = -0.157)
  const stripCenterX = -0.02;
  const stripZ = -2.24;
  const floorTopY = 0.037;
  const stripH = 0.03;
  const stripTopY = floorTopY + stripH;
  const socketXs = [-0.055, 0.015, 0.085];

  const stripBodyMat = new THREE.MeshLambertMaterial({ color: 0xede6df });
  const stripTrimMat = new THREE.MeshLambertMaterial({ color: 0x382d42 });
  const stripSwitchMat = new THREE.MeshLambertMaterial({ color: 0xd94858 });

  const stripBodyGeos: THREE.BufferGeometry[] = [];
  const stripDarkGeos: THREE.BufferGeometry[] = [];

  // Main rounded-profile power strip housing + stepped top deck
  const mainBarGeo = new THREE.BoxGeometry(0.28, stripH, 0.072);
  mainBarGeo.translate(stripCenterX, floorTopY + stripH * 0.5, stripZ);
  stripBodyGeos.push(mainBarGeo);

  const topDeckGeo = new THREE.BoxGeometry(0.264, 0.004, 0.058);
  topDeckGeo.translate(stripCenterX, stripTopY + 0.002, stripZ);
  stripBodyGeos.push(topDeckGeo);

  // Strain-relief grommet on the left end where the main power cord exits toward wall outlet mesh_254
  const grommetGeo = new THREE.BoxGeometry(0.014, 0.014, 0.016);
  grommetGeo.translate(stripCenterX - 0.146, floorTopY + 0.015, stripZ);
  stripDarkGeos.push(grommetGeo);

  // Dark bezel frame around the left-end illuminated red power rocker switch
  const switchBezelGeo = new THREE.BoxGeometry(0.032, 0.006, 0.022);
  switchBezelGeo.translate(stripCenterX - 0.104, stripTopY + 0.004, stripZ);
  stripDarkGeos.push(switchBezelGeo);

  const switchRockerGeo = new THREE.BoxGeometry(0.022, 0.008, 0.014);
  switchRockerGeo.rotateZ(0.14);
  switchRockerGeo.translate(stripCenterX - 0.104, stripTopY + 0.007, stripZ);
  const switchRockerMesh = new THREE.Mesh(switchRockerGeo, stripSwitchMat);
  switchRockerMesh.name = 'floor_power_strip_switch';
  switchRockerMesh.castShadow = true;
  switchRockerMesh.receiveShadow = true;
  roomRoot.add(switchRockerMesh);
  addedWallMeshes.push(switchRockerMesh);

  // 3 Distinct Power Sockets + Moulded 3D Plugs seated cleanly into each socket
  for (let i = 0; i < socketXs.length; i++) {
    const sx = socketXs[i];
    // Recessed circular socket well bezel
    const wellOuterGeo = new THREE.CylinderGeometry(0.021, 0.022, 0.005, 16);
    wellOuterGeo.translate(sx, stripTopY + 0.0055, stripZ);
    stripDarkGeos.push(wellOuterGeo);

    // Light inner socket ring face
    const wellInnerGeo = new THREE.CylinderGeometry(0.0175, 0.0175, 0.006, 16);
    wellInnerGeo.translate(sx, stripTopY + 0.0062, stripZ);
    stripBodyGeos.push(wellInnerGeo);

    // Moulded black 3D power plug seated vertically in the socket + top strain collar
    const plugBodyGeo = new THREE.BoxGeometry(0.028, 0.028, 0.028);
    plugBodyGeo.translate(sx, stripTopY + 0.021, stripZ);
    cableAndPlugGeos.push(plugBodyGeo);

    const plugCollarGeo = new THREE.CylinderGeometry(0.0065, 0.009, 0.011, 10);
    plugCollarGeo.translate(sx, stripTopY + 0.040, stripZ);
    cableAndPlugGeos.push(plugCollarGeo);
  }

  const mergedStripBodyGeo = mergeGeometries(stripBodyGeos, false);
  stripBodyGeos.forEach((g) => g.dispose());
  const stripBodyMesh = new THREE.Mesh(mergedStripBodyGeo, stripBodyMat);
  stripBodyMesh.name = 'floor_power_strip_body';
  stripBodyMesh.castShadow = true;
  stripBodyMesh.receiveShadow = true;
  roomRoot.add(stripBodyMesh);
  addedWallMeshes.push(stripBodyMesh);

  const mergedStripDarkGeo = mergeGeometries(stripDarkGeos, false);
  stripDarkGeos.forEach((g) => g.dispose());
  const stripDarkMesh = new THREE.Mesh(mergedStripDarkGeo, stripTrimMat);
  stripDarkMesh.name = 'floor_power_strip_sockets';
  stripDarkMesh.castShadow = true;
  stripDarkMesh.receiveShadow = true;
  roomRoot.add(stripDarkMesh);
  addedWallMeshes.push(stripDarkMesh);

  const addCableCurve = (
    _name: string,
    pts: Array<[number, number, number]>,
    radius: number,
  ) => {
    const curve = new THREE.CatmullRomCurve3(
      pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
      false,
      'centripetal',
      0.5,
    );
    const tubeGeo = new THREE.TubeGeometry(curve, 28, radius, 8, false);
    cableAndPlugGeos.push(tubeGeo);
  };

  // Floor Power Strip main AC cord -> Single authentic right-side Wall Outlet (mesh_254, plug at X = -0.157, Y = 0.34, Z = -2.35)
  addCableCurve(
    'cable_power_strip_main',
    [
      [stripCenterX - 0.148, floorTopY + 0.015, stripZ],
      [-0.182, floorTopY + 0.014, -2.285],
      [-0.175, floorTopY + 0.022, -2.348],
      [-0.162, 0.155, -2.364],
      [-0.157, 0.275, -2.360],
      [-0.157, 0.338, -2.348],
    ],
    0.0052,
  );

  // Socket 1 (X = -0.055) <- PC Tower (System Unit, rear at Z = -2.263) AC power cable along floor behind desk
  addCableCurve(
    'cable_pc_tower_power',
    [
      [-1.46, 0.145, -2.255],
      [-1.455, 0.075, -2.342],
      [-1.36, 0.046, -2.362],
      [-0.88, 0.045, -2.364],
      [-0.32, 0.045, -2.362],
      [-0.12, 0.052, -2.342],
      [-0.07, 0.088, -2.292],
      [socketXs[0], stripTopY + 0.044, stripZ],
    ],
    0.0046,
  );

  // Socket 2 (X = +0.015) <- Monitor AC power cable (rear panel at Z = -2.223) -> behind desk -> Floor Strip Socket 2
  addCableCurve(
    'cable_monitor_power',
    [
      [-0.995, 0.865, -2.215],
      [-1.002, 0.815, -2.298],
      [-0.995, 0.71, -2.360],
      [-0.86, 0.42, -2.368],
      [-0.52, 0.18, -2.368],
      [-0.18, 0.085, -2.362],
      [-0.02, 0.082, -2.322],
      [socketXs[1], stripTopY + 0.044, stripZ],
    ],
    0.0042,
  );

  // Socket 3 (X = +0.085) <- Articulated PC Desk Lamp (mesh_190)
  // Seamlessly continues from the exact open end of mesh_190's built-in arm wire
  // at [-0.2674, 0.6953, -2.1394] (radius ~0.0028, tangent [+0.737, -0.248, -0.628]),
  // resting flush on the desk surface (Y = 0.683) before draping smoothly over the rear lip.
  addCableCurve(
    'cable_pc_lamp_power',
    [
      [-0.2760, 0.6982, -2.1320],
      [-0.2674, 0.6953, -2.1394],
      [-0.246, 0.6878, -2.160],
      [-0.232, 0.6860, -2.192],
      [-0.222, 0.6860, -2.265],
      [-0.215, 0.6860, -2.326],
      [-0.207, 0.6830, -2.353],
      [-0.180, 0.642, -2.366],
      [-0.065, 0.440, -2.368],
      [0.045, 0.220, -2.362],
      [0.080, 0.118, -2.312],
      [socketXs[2], stripTopY + 0.044, stripZ],
    ],
    0.003,
  );

  // Monitor DisplayPort/HDMI video cable (rear panel right of stand neck) -> cleanly behind desk -> PC Tower GPU
  addCableCurve(
    'cable_monitor_video',
    [
      [-0.915, 0.865, -2.215],
      [-0.955, 0.81, -2.295],
      [-1.03, 0.71, -2.36],
      [-1.18, 0.58, -2.37],
      [-1.33, 0.43, -2.364],
      [-1.415, 0.285, -2.332],
      [-1.425, 0.255, -2.255],
    ],
    0.0042,
  );

  // Keyboard USB cable -> exits keyboard above extended mouse pad -> across desk around left of monitor base -> behind desk -> PC Tower rear USB
  addCableCurve(
    'cable_keyboard_usb',
    [
      [-1.02, 0.6915, -1.936],
      [-1.055, 0.6905, -2.012],
      [-1.115, 0.687, -2.145],
      [-1.16, 0.687, -2.295],
      [-1.19, 0.687, -2.352],
      [-1.225, 0.665, -2.368],
      [-1.33, 0.51, -2.368],
      [-1.435, 0.365, -2.335],
      [-1.455, 0.34, -2.255],
    ],
    0.0032,
  );

  // Mouse USB cable -> exits mouse above extended mouse pad -> across desk right side -> behind desk -> PC Tower rear USB
  addCableCurve(
    'cable_mouse_usb',
    [
      [-0.56, 0.6915, -1.924],
      [-0.572, 0.6905, -2.012],
      [-0.585, 0.687, -2.11],
      [-0.66, 0.687, -2.285],
      [-0.76, 0.687, -2.352],
      [-0.84, 0.662, -2.368],
      [-1.1, 0.56, -2.37],
      [-1.335, 0.44, -2.362],
      [-1.425, 0.34, -2.33],
      [-1.44, 0.315, -2.255],
    ],
    0.003,
  );

  // 3D Moulded Rear Audio Terminal & Strain-Relief Plug on the back face of the single compact desktop speaker
  // Speaker is centered at (-1.36, 0.683, -2.08) with rotY = 0.28 and half-depth = 0.03256m -> rear face center at (-1.3690, 0.700, -2.1113)
  const spRearYaw = 0.28;
  const spTermPlateGeo = new THREE.BoxGeometry(0.024, 0.028, 0.004);
  spTermPlateGeo.rotateY(spRearYaw);
  spTermPlateGeo.translate(-1.3687, 0.700, -2.1103);
  cableAndPlugGeos.push(spTermPlateGeo);

  const spPlugBarrelGeo = new THREE.CylinderGeometry(0.0058, 0.0058, 0.015, 12);
  spPlugBarrelGeo.rotateX(Math.PI / 2);
  spPlugBarrelGeo.rotateY(spRearYaw);
  spPlugBarrelGeo.translate(-1.3705, 0.700, -2.1165);
  cableAndPlugGeos.push(spPlugBarrelGeo);

  const spStrainBootGeo = new THREE.CylinderGeometry(0.0036, 0.0056, 0.012, 10);
  spStrainBootGeo.rotateX(Math.PI / 2);
  spStrainBootGeo.rotateY(spRearYaw);
  spStrainBootGeo.translate(-1.3732, 0.700, -2.1260);
  cableAndPlugGeos.push(spStrainBootGeo);

  // 3D Moulded Rear Audio Jack Plug seated flush in the rear I/O panel of the PC Tower (mesh_340, rear Z = -2.263)
  const pcAudioPlugGeo = new THREE.CylinderGeometry(0.0056, 0.0056, 0.016, 12);
  pcAudioPlugGeo.rotateX(Math.PI / 2);
  pcAudioPlugGeo.translate(-1.450, 0.365, -2.265);
  cableAndPlugGeos.push(pcAudioPlugGeo);

  const pcAudioBootGeo = new THREE.CylinderGeometry(0.0035, 0.0054, 0.012, 10);
  pcAudioBootGeo.rotateX(Math.PI / 2);
  pcAudioBootGeo.translate(-1.450, 0.365, -2.276);
  cableAndPlugGeos.push(pcAudioBootGeo);

  // Single compact desktop speaker audio cable -> anchored inside speaker rear jack -> through strain-relief boot ->
  // across desk -> over rear desk edge -> plugged straight into PC Tower rear audio I/O jack
  addCableCurve(
    'cable_speaker_single',
    [
      [-1.364, 0.700, -2.094],
      [-1.369, 0.700, -2.1113],
      [-1.3735, 0.699, -2.127],
      [-1.378, 0.6865, -2.156],
      [-1.384, 0.6862, -2.248],
      [-1.391, 0.6862, -2.338],
      [-1.398, 0.674, -2.357],
      [-1.415, 0.632, -2.368],
      [-1.436, 0.485, -2.366],
      [-1.448, 0.372, -2.322],
      [-1.450, 0.365, -2.276],
      [-1.450, 0.365, -2.248],
    ],
    0.0033,
  );

  // 12. CUSTOM-DESIGNED EXTENDED DESK MOUSE PAD under the keyboard (mesh_229) and mouse (mesh_232) on the computer desk (Y = 0.683)
  const padW = 0.89;
  const padD = 0.35;
  const padH = 0.0034;
  const padCenterX = -0.925;
  const padCenterZ = -1.855;
  const deskSurfaceY = 0.683;

  // Lift keyboard and mouse so they sit cleanly atop the extended desk mat,
  // and shift headphones (mesh_231) slightly right so they sit neatly on the wood desk beside the mouse pad
  const kbMesh = roomRoot.getObjectByName('mesh_229');
  if (kbMesh) {
    kbMesh.position.y += padH + 0.0026;
    kbMesh.updateMatrix();
  }
  const mouseMesh = roomRoot.getObjectByName('mesh_232');
  if (mouseMesh) {
    mouseMesh.position.y += padH + 0.0018;
    mouseMesh.updateMatrix();
  }
  const headphonesMesh = roomRoot.getObjectByName('mesh_231');
  if (headphonesMesh) {
    headphonesMesh.position.x += 0.21;
    headphonesMesh.position.z += 0.02;
    headphonesMesh.updateMatrix();
  }

  // Build guaranteed-solid rounded-rectangle slab geometry with upward-facing top cap and planar [0..1] UVs
  const createRoundedSlabGeo = (
    w: number,
    d: number,
    h: number,
    r: number,
  ): THREE.BufferGeometry => {
    const hw = w * 0.5;
    const hd = d * 0.5;
    const shape = new THREE.Shape();
    shape.moveTo(-hw + r, -hd);
    shape.lineTo(hw - r, -hd);
    shape.absarc(hw - r, -hd + r, r, -Math.PI / 2, 0, false);
    shape.lineTo(hw, hd - r);
    shape.absarc(hw - r, hd - r, r, 0, Math.PI / 2, false);
    shape.lineTo(-hw + r, hd);
    shape.absarc(-hw + r, hd - r, r, Math.PI / 2, Math.PI, false);
    shape.lineTo(-hw, -hd + r);
    shape.absarc(-hw + r, -hd + r, r, Math.PI, Math.PI * 1.5, false);

    const topGeo = new THREE.ShapeGeometry(shape, 12).toNonIndexed();
    topGeo.rotateX(-Math.PI / 2);
    topGeo.translate(0, h, 0);

    const pts = shape.getPoints(12);
    const rimPos: number[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const x0 = p0.x;
      const z0 = -p0.y;
      const x1 = p1.x;
      const z1 = -p1.y;
      rimPos.push(
        x0, 0, z0, x1, 0, z1, x1, h, z1,
        x0, 0, z0, x1, h, z1, x0, h, z0,
      );
    }
    const rimGeo = new THREE.BufferGeometry();
    rimGeo.setAttribute('position', new THREE.Float32BufferAttribute(rimPos, 3));
    rimGeo.computeVertexNormals();
    rimGeo.setAttribute(
      'uv',
      new THREE.Float32BufferAttribute(new Float32Array((rimPos.length / 3) * 2), 2),
    );

    const merged = mergeGeometries([topGeo, rimGeo], false)!;
    topGeo.dispose();
    rimGeo.dispose();

    const posAttr = merged.attributes.position as THREE.BufferAttribute;
    const uvAttr = merged.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const u = (posAttr.getX(i) + hw) / w;
      const v = 1.0 - (posAttr.getZ(i) + hd) / d;
      uvAttr.setXY(i, Math.max(0, Math.min(1, u)), Math.max(0, Math.min(1, v)));
    }
    uvAttr.needsUpdate = true;
    return merged;
  };

  // Build custom high-resolution stealth matte-black woven cloth deskmat texture (1024x402)
  const buildExtendedMousePadTexture = (): THREE.CanvasTexture => {
    const cw = 1024;
    const ch = 402;
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d')!;

    // 1. Deep matte-black ballistic cloth base gradient
    const bgGrad = ctx.createLinearGradient(0, 0, cw, ch);
    bgGrad.addColorStop(0, '#101114');
    bgGrad.addColorStop(0.5, '#0c0d10');
    bgGrad.addColorStop(1, '#0e0f12');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, cw, ch);

    // 2. Subtle cordura / micro-weave fabric grain across the surface
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.018)';
    for (let y = 0; y < ch; y += 3) {
      ctx.fillRect(0, y, cw, 1);
    }
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    for (let x = 0; x < cw; x += 3) {
      ctx.fillRect(x, 0, 1, ch);
    }
    ctx.restore();

    // 3. Understated tonal dark-charcoal geometric panel accents (monochrome black-on-black)
    ctx.save();
    ctx.fillStyle = 'rgba(26, 28, 34, 0.42)';
    ctx.beginPath();
    ctx.moveTo(cw * 0.58, 0);
    ctx.lineTo(cw, 0);
    ctx.lineTo(cw, ch * 0.65);
    ctx.lineTo(cw * 0.72, ch);
    ctx.lineTo(cw * 0.36, ch);
    ctx.closePath();
    ctx.fill();

    // Subtle matte charcoal topographic contours
    for (let layer = 0; layer < 9; layer++) {
      const yBase = 36 + layer * 40;
      ctx.strokeStyle = layer % 2 === 0 ? 'rgba(42, 45, 54, 0.36)' : 'rgba(30, 32, 39, 0.44)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let x = 0; x <= cw; x += 14) {
        const nx = x / cw;
        const wave1 = Math.sin(nx * Math.PI * 2.8 + layer * 0.6) * 22;
        const wave2 = Math.cos(nx * Math.PI * 4.5 - layer * 0.35) * 12;
        const y = yBase + wave1 + wave2;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();

    // 4. Subtle tonal mouse-zone alignment reticle & corner brackets on the right side
    ctx.save();
    const rx = 875;
    const ry = 200;
    ctx.strokeStyle = 'rgba(62, 66, 78, 0.34)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(rx, ry, 30, 0, Math.PI * 2);
    ctx.moveTo(rx - 40, ry);
    ctx.lineTo(rx - 18, ry);
    ctx.moveTo(rx + 18, ry);
    ctx.lineTo(rx + 40, ry);
    ctx.moveTo(rx, ry - 40);
    ctx.lineTo(rx, ry - 18);
    ctx.moveTo(rx, ry + 18);
    ctx.lineTo(rx, ry + 40);
    ctx.stroke();

    // Minimalist stealth corner framing brackets
    ctx.strokeStyle = 'rgba(66, 70, 82, 0.38)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(28, 52);
    ctx.lineTo(28, 28);
    ctx.lineTo(62, 28);
    ctx.moveTo(cw - 28, 52);
    ctx.lineTo(cw - 28, 28);
    ctx.lineTo(cw - 62, 28);
    ctx.moveTo(28, ch - 52);
    ctx.lineTo(28, ch - 28);
    ctx.lineTo(62, ch - 28);
    ctx.moveTo(cw - 28, ch - 52);
    ctx.lineTo(cw - 28, ch - 28);
    ctx.lineTo(cw - 62, ch - 28);
    ctx.stroke();

    // Minimal monochrome woven brand tab on bottom-right
    ctx.fillStyle = '#17191f';
    ctx.beginPath();
    ctx.roundRect(cw - 148, ch - 46, 108, 18, 3);
    ctx.fill();
    ctx.fillStyle = 'rgba(161, 161, 170, 0.55)';
    ctx.font = '600 9px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillText('STEALTH MAT · 900x350', cw - 140, ch - 34);
    ctx.restore();

    // 5. Realistic black-on-charcoal perimeter overlock stitching
    ctx.save();
    ctx.strokeStyle = 'rgba(54, 58, 68, 0.55)';
    ctx.lineWidth = 2.8;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.roundRect(10, 10, cw - 20, ch - 20, 20);
    ctx.stroke();
    ctx.restore();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
  };

  // Outer stitched black overlock border trim
  const padBorderGeo = createRoundedSlabGeo(padW, padD, padH, 0.022);
  padBorderGeo.translate(padCenterX, deskSurfaceY, padCenterZ);

  const padBorderMat = new THREE.MeshLambertMaterial({
    name: 'extended_mousepad_border_mat',
    color: 0x111216,
  });
  const padBorderMesh = new THREE.Mesh(padBorderGeo, padBorderMat);
  padBorderMesh.name = 'extended_desk_mousepad_border';
  padBorderMesh.castShadow = false;
  padBorderMesh.receiveShadow = true;
  roomRoot.add(padBorderMesh);
  addedWallMeshes.push(padBorderMesh);

  // Inner matte-black cloth surface with normalized [0..1] planar UVs
  const innerW = padW - 0.010;
  const innerD = padD - 0.010;
  const padInnerGeo = createRoundedSlabGeo(innerW, innerD, padH + 0.0008, 0.018);
  padInnerGeo.translate(padCenterX, deskSurfaceY, padCenterZ);

  const padInnerMat = new THREE.MeshLambertMaterial({
    name: 'extended_mousepad_surface_mat',
    color: 0xffffff,
    map: buildExtendedMousePadTexture(),
  });
  const padInnerMesh = new THREE.Mesh(padInnerGeo, padInnerMat);
  padInnerMesh.name = 'extended_desk_mousepad_surface';
  padInnerMesh.castShadow = false;
  padInnerMesh.receiveShadow = true;
  roomRoot.add(padInnerMesh);
  addedWallMeshes.push(padInnerMesh);

  if (cableAndPlugGeos.length > 0) {
    const mergedCablesGeo = mergeGeometries(cableAndPlugGeos, false);
    for (let i = 0; i < cableAndPlugGeos.length; i++) {
      cableAndPlugGeos[i].dispose();
    }
    const mergedCablesMesh = new THREE.Mesh(mergedCablesGeo, cableMat);
    mergedCablesMesh.name = 'added_cables_and_plugs_merged';
    mergedCablesMesh.castShadow = true;
    mergedCablesMesh.receiveShadow = true;
    roomRoot.add(mergedCablesMesh);
    addedWallMeshes.push(mergedCablesMesh);
  }

  roomRoot.updateMatrixWorld(true);

  return {
    monitorTransform,
    vanityMirrorTransform,
    localObstacles: [
      // Bed (mesh_176)
      { kind: 'box', minX: -2.33, maxX: -0.36, minZ: 0.93, maxZ: 2.29 },
      // Plush armchair near the bed facing the window (mesh_276)
      { kind: 'box', minX: -1.18, maxX: -0.5, minZ: 0.02, maxZ: 0.7 },
      // Wardrobe along +Z wall (mesh_304 + doors)
      { kind: 'box', minX: -0.1, maxX: 1.01, minZ: 1.8, maxZ: 2.4 },
      // Small round trash can beside the wardrobe (mesh_218)
      { kind: 'circle', cx: 1.18, cz: 2.22, r: 0.12 },
      // White 2-door cabinet centered under the window (mesh_203)
      { kind: 'box', minX: -2.33, maxX: -1.94, minZ: -0.45, maxZ: 0.45 },
      // PC Desk + under-desk PC tower along -Z wall (mesh_221, mesh_340)
      { kind: 'box', minX: -1.7, maxX: -0.2, minZ: -2.35, maxZ: -1.51 },
      // Round PC swivel chair in front of left half of PC desk (mesh_180)
      { kind: 'circle', cx: -1.29, cz: -1.16, r: 0.27 },
      // 4-drawer chest along -Z wall (mesh_242)
      { kind: 'box', minX: 0.45, maxX: 0.85, minZ: -2.38, maxZ: -1.96 },
      // Upright piano cabinet + keybed in the (+X, -Z) corner below/left of the air conditioner
      { kind: 'box', minX: 2.115, maxX: 2.625, minZ: -2.335, maxZ: -0.785 },
      // Round piano stool centered in front of the piano
      { kind: 'circle', cx: 1.924, cz: -1.562, r: 0.175 },
      // Low vinyl/record cabinet below the air conditioner (+X wall)
      { kind: 'box', minX: 2.24, maxX: 2.63, minZ: -0.53, maxZ: 0.33 },
      // Entryway slipper bench beneath the wall mirror (+Z wall)
      { kind: 'box', minX: 1.37, maxX: 2.15, minZ: 2.05, maxZ: 2.39 },
      // Cozy Kotatsu floor table & draped blanket footprint (clear of bed rug, wardrobe & vinyl cabinet)
      { kind: 'box', minX: 0.72, maxX: 1.64, minZ: 0.10, maxZ: 1.02 },
      // Sleek tower fan in the (-X, -Z) room corner beside the computer desk
      { kind: 'circle', cx: -2.10, cz: -2.12, r: 0.16 },
    ],
    // Open floor beside the Floor Desk, looking toward the Window Desk, Bed, and PC Desk
    localSpawnX: 0.15,
    localSpawnZ: -0.35,
    spawnYaw: 0.95,
    addedWallMeshes,
  };
}
