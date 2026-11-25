import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export interface LayoutObstacleBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface RoomLayoutResult {
  monitorTransform: THREE.Matrix4;
  tallMirrorTransform: THREE.Matrix4;
  vanityMirrorTransform: THREE.Matrix4;
  /** Obstacle boxes in roomRoot-local XZ coordinates (add roomRoot.position.x/z for world space). */
  localObstacles: LayoutObstacleBox[];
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
    // Second unused wall socket & plug (we add dedicated outlets & continuous cables for all electronics below)
    'mesh_255',
    'mesh_358',
  ];
  for (let i = 0; i < hiddenMeshNames.length; i++) {
    const obj = roomRoot.getObjectByName(hiddenMeshNames[i]);
    if (obj) obj.visible = false;
  }

  // Smoothly route the pink PC desk lamp's 3D cable rings (mesh_190) in roomRoot-local space
  // directly into the bottom of the black wall plug (mesh_340 at [-2.320, 0.335, 0.818] inside outlet mesh_254),
  // preserving each ring's circular cross-section so the cable is never cut off or pinched.
  const vTmp = new THREE.Vector3();
  const pcLampMesh = roomRoot.getObjectByName('mesh_190') as THREE.Mesh | undefined;
  if (pcLampMesh?.geometry?.attributes?.position) {
    pcLampMesh.updateMatrix();
    const pos = pcLampMesh.geometry.attributes.position as THREE.BufferAttribute;
    const invMat = pcLampMesh.matrix.clone().invert();

    interface CordVert {
      idx: number;
      x: number;
      y: number;
      z: number;
    }
    const rings: Array<{ verts: CordVert[]; cx: number; cy: number; cz: number }> = [];
    for (let i = 0; i < pos.count; i++) {
      vTmp.fromBufferAttribute(pos, i).applyMatrix4(pcLampMesh.matrix);
      if (vTmp.z < 0.89 && vTmp.y < 0.77) {
        const pt: CordVert = { idx: i, x: vTmp.x, y: vTmp.y, z: vTmp.z };
        let matched = false;
        for (let r = 0; r < rings.length; r++) {
          const cl = rings[r];
          if (Math.hypot(pt.x - cl.cx, pt.y - cl.cy, pt.z - cl.cz) < 0.025) {
            cl.verts.push(pt);
            const n = cl.verts.length;
            cl.cx = cl.verts.reduce((s, a) => s + a.x, 0) / n;
            cl.cy = cl.verts.reduce((s, a) => s + a.y, 0) / n;
            cl.cz = cl.verts.reduce((s, a) => s + a.z, 0) / n;
            matched = true;
            break;
          }
        }
        if (!matched) {
          rings.push({ verts: [pt], cx: pt.x, cy: pt.y, cz: pt.z });
        }
      }
    }

    // Smooth target centerline curve from desk edge (Ring 0) down and into the black plug in outlet mesh_254
    const targetCenters: Array<[number, number, number]> = [
      [-2.164, 0.697, 0.884], // Ring 0 (at lamp base)
      [-2.175, 0.695, 0.859], // Ring 1
      [-2.183, 0.679, 0.842], // Ring 2
      [-2.188, 0.642, 0.834], // Ring 3
      [-2.196, 0.563, 0.828], // Ring 4
      [-2.212, 0.455, 0.822], // Ring 5
      [-2.235, 0.355, 0.819], // Ring 6
      [-2.262, 0.285, 0.818], // Ring 7
      [-2.288, 0.262, 0.818], // Ring 8 (bottom of gentle loop)
      [-2.308, 0.282, 0.818], // Ring 9
      [-2.318, 0.312, 0.818], // Ring 10
      [-2.321, 0.334, 0.818], // Ring 11 (enters bottom of plug in mesh_254)
      [-2.323, 0.352, 0.818], // Ring 12 (inside plug body)
    ];

    for (let r = 0; r < rings.length; r++) {
      const cl = rings[r];
      const tc = targetCenters[Math.min(r, targetCenters.length - 1)];
      const scaleR = r >= targetCenters.length ? 0.25 : 1.0;
      for (let k = 0; k < cl.verts.length; k++) {
        const pt = cl.verts[k];
        const nx = tc[0] + (pt.x - cl.cx) * scaleR;
        const ny = tc[1] + (pt.y - cl.cy) * scaleR;
        const nz = tc[2] + (pt.z - cl.cz) * scaleR;
        vTmp.set(nx, ny, nz).applyMatrix4(invMat);
        pos.setXYZ(pt.idx, vTmp.x, vTmp.y, vTmp.z);
      }
    }
    pos.needsUpdate = true;
    pcLampMesh.geometry.computeBoundingSphere();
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
    ['mesh_203', 'mesh_241', 'mesh_269'], // white 2-door cabinet + potted plant
    1.8955,
    -2.32,
    -2.28,
    0.0,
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

  // 5. DESK WITH PC + SWIVEL CHAIR + WALL OUTLET & CONTINUOUS CABLE (Right wall -Z)
  const monitorTransform = moveCluster(
    roomRoot,
    [
      'mesh_221', // PC desk
      'mesh_230', // PC monitor
      'mesh_229', // keyboard
      'mesh_232', // mouse
      'mesh_231', // headphones
      'mesh_190', // articulated desk lamp + continuous power cord
      'mesh_340', // PC tower, router & power plug
      'mesh_254', // wall outlet (for desk lamp & PC plug)
      'mesh_208', // pink desk floor mat
      'mesh_180', // pink swivel PC chair
    ],
    -2.35,
    1.61,
    -0.95,
    -2.39,
    -Math.PI / 2,
  );
  // Nudge the thin desk floor mat 3mm above the floorboards so it never z-fights at grazing angles
  const deskMatObj = roomRoot.getObjectByName('mesh_208');
  if (deskMatObj) deskMatObj.position.y += 0.003;

  // 6. 4-DRAWER CHEST + UPPER WALL CUBBY SHELF (Centered cleanly along -Z wall between PC desk and Vanity desk)
  const shelfNames = ['mesh_260', 'mesh_188', 'mesh_259'];
  moveCluster(roomRoot, shelfNames, 1.91, 2.4, 0.65, -2.39, Math.PI);
  for (let i = 0; i < shelfNames.length; i++) {
    const sObj = roomRoot.getObjectByName(shelfNames[i]);
    if (sObj) {
      sObj.position.y += 0.16;
      sObj.updateMatrix();
    }
  }
  moveCluster(roomRoot, ['mesh_242'], 0.29, 2.19, 0.65, -2.19, Math.PI);

  // 7. DESK WITH A MIRROR + CHAIR WITHOUT BACKREST (Bottom-Right along the -Z wall)
  const vanityMirrorTransform = moveCluster(
    roomRoot,
    [
      'mesh_183', // desk / vanity table
      'mesh_184', // desk mirror
      'mesh_193', // desk lamp
      'mesh_253', // desk accessories tray
      'mesh_244', // flower vase
      'mesh_270', // flower
    ],
    -0.21,
    -2.32,
    2.02,
    -2.32,
    0,
  );

  // Chair without backrest (pink vanity stool) moved directly in front of the Desk with a mirror
  moveCluster(
    roomRoot,
    ['mesh_289'],
    -0.27,
    -1.82,
    1.96,
    -1.78,
    0,
  );

  // 8. FLOOR DESK (Moved into open floor space at X = 1.08, Z = -0.52 so its oval rug/mattress mesh_286 never overlaps the bed or bed rug mesh_282)
  moveCluster(
    roomRoot,
    ['mesh_274', 'mesh_286', 'mesh_159', 'mesh_265', 'mesh_266', 'mesh_267'],
    1.05,
    -0.02,
    1.08,
    -0.52,
    0,
  );

  // 9. TALL LEANING FLOOR MIRROR (Top-Right corner -X/-Z, angled toward open floor & bed)
  const tallMirrorTransform = moveCluster(
    roomRoot,
    ['mesh_185'],
    -2.1934,
    -1.4286,
    -2.12,
    -1.92,
    -0.38,
  );

  // 10. Seamlessly patch the North (-Z) wall cutout originally hidden behind the old wardrobe
  const addedWallMeshes: THREE.Mesh[] = [];
  const wallObj = roomRoot.getObjectByName('mesh_275') as THREE.Mesh | undefined;
  const wallMat = wallObj
    ? Array.isArray(wallObj.material)
      ? wallObj.material[0]
      : wallObj.material
    : null;
  if (wallMat) {
    const patchGeo = new THREE.BufferGeometry();
    const positions = new Float32Array([
      -2.012, 0.036, -2.405,
      -1.233, 0.036, -2.406,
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
      -1.0444, 0.0014,
      -0.6582, 0.0014,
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

  // 11. ADD NEW WALL OUTLETS & CONTINUOUS 3D CABLES FOR SYSTEM UNIT, MONITOR, KEYBOARD, MOUSE, HEADPHONES, ROUTER & VANITY LAMP
  const baseOutlet = roomRoot.getObjectByName('mesh_254') as THREE.Mesh | undefined;
  const pcTowerObj = roomRoot.getObjectByName('mesh_340') as THREE.Mesh | undefined;
  const cableMat =
    (pcTowerObj
      ? Array.isArray(pcTowerObj.material)
        ? pcTowerObj.material[0]
        : pcTowerObj.material
      : null) || new THREE.MeshStandardMaterial({ color: 0x261d2e, roughness: 0.7 });

  // Clone authentic wall outlet mesh_254 (currently centered at x = -0.157, y = 0.375, z = -2.383) to add new wall sockets
  const newOutletXs = [
    -1.36, // Outlet A: behind System Unit (PC Tower) & Router
    -1.16, // Outlet B: behind Monitor
    1.656, // Outlet C: behind Vanity Desk Lamp
  ];
  const cableAndPlugGeos: THREE.BufferGeometry[] = [];
  if (baseOutlet) {
    for (let i = 0; i < newOutletXs.length; i++) {
      const targetOutletX = newOutletXs[i];
      const outletClone = baseOutlet.clone();
      outletClone.name = `added_wall_outlet_${i}`;
      outletClone.visible = true;
      outletClone.position.x += targetOutletX - -0.157;
      outletClone.updateMatrix();
      roomRoot.add(outletClone);
      addedWallMeshes.push(outletClone);

      // Add a moulded 3D power plug inserted into each new wall outlet
      const plugGeo = new THREE.BoxGeometry(0.034, 0.044, 0.032);
      plugGeo.translate(targetOutletX, 0.366, -2.368);
      cableAndPlugGeos.push(plugGeo);
    }
  }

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
    const tubeGeo = new THREE.TubeGeometry(curve, 16, radius, 6, false);
    cableAndPlugGeos.push(tubeGeo);
  };

  // System Unit (PC Tower) main AC power cable -> Wall Outlet A (-1.36)
  addCableCurve(
    'cable_pc_tower_power',
    [
      [-1.44, 0.38, -2.29],
      [-1.44, 0.33, -2.35],
      [-1.41, 0.24, -2.365],
      [-1.37, 0.28, -2.368],
      [-1.36, 0.355, -2.368],
    ],
    0.0052,
  );

  // Router power cable -> Wall Outlet A (-1.36)
  addCableCurve(
    'cable_router_power',
    [
      [-1.49, 0.695, -2.35],
      [-1.47, 0.64, -2.375],
      [-1.41, 0.49, -2.375],
      [-1.365, 0.375, -2.368],
    ],
    0.0036,
  );

  // Router Ethernet LAN cable -> System Unit (PC Tower) rear I/O
  addCableCurve(
    'cable_router_lan',
    [
      [-1.46, 0.695, -2.34],
      [-1.46, 0.63, -2.365],
      [-1.46, 0.48, -2.355],
      [-1.46, 0.35, -2.29],
    ],
    0.0036,
  );

  // Monitor AC power cable -> Wall Outlet B (-1.16)
  addCableCurve(
    'cable_monitor_power',
    [
      [-0.98, 0.82, -2.26],
      [-1.02, 0.72, -2.34],
      [-1.08, 0.64, -2.372],
      [-1.13, 0.42, -2.374],
      [-1.155, 0.28, -2.372],
      [-1.16, 0.355, -2.368],
    ],
    0.0048,
  );

  // Monitor DisplayPort / HDMI video cable -> System Unit (PC Tower) GPU port
  addCableCurve(
    'cable_monitor_video',
    [
      [-0.93, 0.82, -2.26],
      [-0.98, 0.71, -2.34],
      [-1.16, 0.66, -2.365],
      [-1.34, 0.50, -2.35],
      [-1.42, 0.29, -2.29],
    ],
    0.0046,
  );

  // Keyboard USB cable -> across desk -> System Unit (PC Tower) rear USB
  addCableCurve(
    'cable_keyboard_usb',
    [
      [-1.02, 0.692, -1.98],
      [-1.04, 0.686, -2.14],
      [-1.14, 0.686, -2.32],
      [-1.28, 0.675, -2.365],
      [-1.40, 0.48, -2.35],
      [-1.45, 0.32, -2.29],
    ],
    0.0035,
  );

  // Mouse USB cable -> across desk -> System Unit (PC Tower) rear USB
  addCableCurve(
    'cable_mouse_usb',
    [
      [-0.56, 0.690, -1.97],
      [-0.58, 0.686, -2.15],
      [-0.76, 0.686, -2.32],
      [-1.08, 0.686, -2.355],
      [-1.30, 0.67, -2.365],
      [-1.42, 0.46, -2.345],
      [-1.45, 0.33, -2.29],
    ],
    0.0032,
  );

  // Headphones audio cable -> across desk -> System Unit (PC Tower) audio jack
  addCableCurve(
    'cable_headphones_audio',
    [
      [-0.58, 0.692, -1.81],
      [-0.49, 0.686, -1.98],
      [-0.56, 0.686, -2.24],
      [-0.86, 0.686, -2.35],
      [-1.26, 0.675, -2.365],
      [-1.41, 0.47, -2.34],
      [-1.43, 0.34, -2.29],
    ],
    0.003,
  );

  // Vanity Desk Lamp (mesh_193) power cable -> Wall Outlet C (1.656)
  addCableCurve(
    'cable_vanity_lamp_power',
    [
      [1.656, 0.755, -2.22],
      [1.656, 0.750, -2.315],
      [1.656, 0.72, -2.355],
      [1.656, 0.52, -2.372],
      [1.642, 0.28, -2.372],
      [1.656, 0.355, -2.368],
    ],
    0.0042,
  );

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
    tallMirrorTransform,
    vanityMirrorTransform,
    localObstacles: [
      // Top-Left Bed
      { minX: -2.38, maxX: -0.32, minZ: 0.88, maxZ: 2.38 },
      // Sofa chair with armrests near the bed facing window
      { minX: -1.24, maxX: -0.44, minZ: -0.02, maxZ: 0.76 },
      // Wardrobe + trash can along +Z wall near the bed
      { minX: -0.15, maxX: 1.38, minZ: 1.76, maxZ: 2.42 },
      // Top-Center Desk with a flower pot centered under window
      { minX: -2.38, maxX: -1.86, minZ: -0.5, maxZ: 0.5 },
      // Right wall (-Z) Desk with PC + Swivel Chair
      { minX: -1.75, maxX: -0.15, minZ: -2.42, maxZ: -1.0 },
      // 4-drawer chest + Desk with mirror + vanity stool along -Z wall
      { minX: 0.35, maxX: 2.55, minZ: -2.42, maxZ: -1.56 },
      // Open-space Floor Desk (shifted so its rug/mattress never overlaps the bed)
      { minX: 0.72, maxX: 1.44, minZ: -1.38, maxZ: 0.34 },
    ],
    // Open floor beside the Floor Desk, looking toward the Window Desk, Bed, and PC Desk
    localSpawnX: 0.15,
    localSpawnZ: -0.35,
    spawnYaw: 0.95,
    addedWallMeshes,
  };
}
