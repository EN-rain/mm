import * as THREE from 'three';
import { createGltfLoader } from './gltfLoaderFactory';
import { linearHex } from './colorUtils';

export interface ExploreController {
  isActive: () => boolean;
  preload: () => void;
  setActive: (
    enable: boolean,
    skipReturnFly: boolean,
    onExitSyncCamera: (pos: THREE.Vector3, target: THREE.Vector3, skipReturnFly: boolean) => void,
  ) => void;
  setVirtualMove: (right: number, forward: number) => void;
  toggleFreeLook: () => void;
  update: (dt: number, flyDt?: number) => void;
  onBeforeMirrorRender: () => void;
  onAfterMirrorRender: () => void;
  dispose: () => void;
}

export interface ExploreControllerOptions {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  domElement: HTMLCanvasElement;
  roomOrigin: THREE.Vector3;
  floorY: number;
  layoutObstacles: ExploreObstacle[];
  spawnX: number;
  spawnZ: number;
  spawnYaw: number;
  maxAniso: number;
  getPhoneProgress: () => number;
  onAvatarReady?: (avatarGroup: THREE.Group, markRenderReady: () => void) => void;
  onPointerLockChange: (isLocked: boolean) => void;
}

type ExploreObstacle =
  | { kind?: 'box'; minX: number; maxX: number; minZ: number; maxZ: number }
  | { kind: 'circle'; cx: number; cz: number; r: number };

interface ExploreEnterFly {
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  fromQuat: THREE.Quaternion;
  toQuat: THREE.Quaternion;
  toYaw: number;
  t: number;
  dur: number;
  skipFirstStep: boolean;
}

type MitaAnimKey = 'idle' | 'walk' | 'strafeL' | 'strafeR';

export function createExploreController(opts: ExploreControllerOptions): ExploreController {
  const {
    scene,
    camera,
    domElement,
    roomOrigin,
    floorY,
    layoutObstacles,
    spawnX,
    spawnZ,
    spawnYaw,
    maxAniso,
    getPhoneProgress,
    onAvatarReady,
    onPointerLockChange,
  } = opts;

  const bedroomFloorY = floorY;
  const bedroomCenterX = roomOrigin.x;
  const bedroomCenterZ = roomOrigin.z;

  // Petite character capsule radius (0.16m) gives accurate clearance through real gaps while preventing camera near-clip
  const PLAYER_RADIUS = 0.16;

  // Room interior walls (mesh_275: X -2.38..2.64, Z -2.40..2.40) inset tightly by player radius
  const walkBounds = {
    minX: bedroomCenterX - 2.21,
    maxX: bedroomCenterX + 2.47,
    minZ: bedroomCenterZ - 2.23,
    maxZ: bedroomCenterZ + 2.23,
  };

  const obstacles: ExploreObstacle[] = layoutObstacles.map((obs) =>
    obs.kind === 'circle'
      ? {
          kind: 'circle',
          cx: bedroomCenterX + obs.cx,
          cz: bedroomCenterZ + obs.cz,
          r: obs.r,
        }
      : {
          kind: 'box',
          minX: bedroomCenterX + obs.minX,
          maxX: bedroomCenterX + obs.maxX,
          minZ: bedroomCenterZ + obs.minZ,
          maxZ: bedroomCenterZ + obs.maxZ,
        },
  );

  const _resolvedPos = { x: 0, z: 0 };

  // Smooth iterative circle-vs-AABB and circle-vs-circle solver (glides smoothly around corners and round furniture)
  function resolveCircleCollisions(px: number, pz: number) {
    let x = Math.max(walkBounds.minX, Math.min(walkBounds.maxX, px));
    let z = Math.max(walkBounds.minZ, Math.min(walkBounds.maxZ, pz));

    for (let pass = 0; pass < 4; pass++) {
      for (let i = 0; i < obstacles.length; i++) {
        const obs = obstacles[i];
        if (obs.kind === 'circle') {
          const dx = x - obs.cx;
          const dz = z - obs.cz;
          const minDist = PLAYER_RADIUS + obs.r;
          const distSq = dx * dx + dz * dz;
          if (distSq < minDist * minDist) {
            if (distSq > 1e-8) {
              const dist = Math.sqrt(distSq);
              const push = minDist - dist;
              x += (dx / dist) * push;
              z += (dz / dist) * push;
            } else {
              x += minDist;
            }
          }
        } else {
          const cx = Math.max(obs.minX, Math.min(obs.maxX, x));
          const cz = Math.max(obs.minZ, Math.min(obs.maxZ, z));
          const dx = x - cx;
          const dz = z - cz;
          const distSq = dx * dx + dz * dz;
          if (distSq < PLAYER_RADIUS * PLAYER_RADIUS) {
            if (distSq > 1e-8) {
              const dist = Math.sqrt(distSq);
              const push = PLAYER_RADIUS - dist;
              x += (dx / dist) * push;
              z += (dz / dist) * push;
            } else {
              const dLeft = x - obs.minX;
              const dRight = obs.maxX - x;
              const dBack = z - obs.minZ;
              const dFront = obs.maxZ - z;
              const m = Math.min(dLeft, dRight, dBack, dFront);
              if (m === dLeft) x = obs.minX - PLAYER_RADIUS;
              else if (m === dRight) x = obs.maxX + PLAYER_RADIUS;
              else if (m === dBack) z = obs.minZ - PLAYER_RADIUS;
              else z = obs.maxZ + PLAYER_RADIUS;
            }
          }
        }
      }
      x = Math.max(walkBounds.minX, Math.min(walkBounds.maxX, x));
      z = Math.max(walkBounds.minZ, Math.min(walkBounds.maxZ, z));
    }

    _resolvedPos.x = x;
    _resolvedPos.z = z;
    return _resolvedPos;
  }

  function pushOutOfObstacles(px: number, pz: number) {
    return resolveCircleCollisions(px, pz);
  }

  function resolveWalkPos(nx: number, nz: number, _ox: number, _oz: number) {
    return resolveCircleCollisions(nx, nz);
  }

  const EYE_HEIGHT = bedroomFloorY + 1.14; // Grounded at Smol Raiden's eye level
  const BODY_BACK_OFFSET = 0.115;
  let exploreActive = false;
  let exploreDragging = false;
  let exploreDragPointerId: number | null = null;
  let exploreLastX = 0;
  let exploreLastY = 0;
  let virtualMoveRight = 0;
  let virtualMoveFwd = 0;
  let pointerLockAt = 0;
  const explorePos = new THREE.Vector3(
    bedroomCenterX + spawnX,
    EYE_HEIGHT,
    bedroomCenterZ + spawnZ,
  );
  let exploreYaw = spawnYaw;
  let explorePitch = -0.06;
  let exploreTargetYaw = spawnYaw;
  let exploreTargetPitch = -0.06;
  let exploreEnterFly: ExploreEnterFly | null = null;
  let walkBobPhase = 0.0;
  let walkBobAmp = 0.0;
  let mitaDiagYawOff = 0.0;
  let mitaBodyYaw = spawnYaw;
  let prevExploreYaw = spawnYaw;
  let smoothYawVel = 0.0;
  let smoothHeadPitch = -0.06;
  let smoothHeadYaw = 0.0;
  let smoothHeadRoll = 0.0;
  const _exploreEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const _lookDir = new THREE.Vector3();
  const exploreKeys: Record<string, boolean> = {};
  let disposed = false;

  // Rigged expressive full-body Mita
  const mitaBodyGroup = new THREE.Group();
  mitaBodyGroup.visible = false;
  scene.add(mitaBodyGroup);

  let mitaRoot: THREE.Object3D | null = null;
  let mitaMixer: THREE.AnimationMixer | null = null;
  const mitaActions: Record<MitaAnimKey, THREE.AnimationAction | null> = {
    idle: null,
    walk: null,
    strafeL: null,
    strafeR: null,
  };
  let mitaCurAnim: MitaAnimKey = 'idle';

  // Procedural Head / Neck / Upper-Torso Look Rig
  interface HeadRig {
    chest: THREE.Bone | null;
    neck2: THREE.Bone | null;
    neck1: THREE.Bone | null;
    head: THREE.Bone | null;
    chestRestQ: THREE.Quaternion;
    savedChestQ: THREE.Quaternion;
    hasSavedChestQ: boolean;
    neck2RestQ: THREE.Quaternion;
    neck1RestQ: THREE.Quaternion;
    headRestQ: THREE.Quaternion;
    joints: Array<[THREE.Bone, number, number, number]>;
  }
  let headRig: HeadRig | null = null;

  // Procedural 12-Chain Skirt Elliptical Thigh-Collision + Gravity Drape Rig
  interface SkirtChain {
    bones: THREE.Object3D[]; // [root, seg1, seg2, hem, tipEnd]
    restQs: THREE.Quaternion[];
    localHingeAxes: THREE.Vector3[]; // outward drape hinge axis in each bone's parent-local frame
    restPads: [number, number, number]; // bind-pose thigh-ellipse clearance baseline (prevents idle puffing)
    angle: number; // azimuth around hips (0 = front, PI = back, +PI/2 = left, -PI/2 = right)
    isOuterSide: boolean; // side chains near Mita's arms stay sleek to avoid hand/forearm clipping
    currentFlare: number;
    flareVel: number;
  }
  interface SkirtRig {
    hips: THREE.Bone;
    leftLeg: THREE.Bone;
    rightLeg: THREE.Bone;
    legLocalLen: number;
    chains: SkirtChain[];
    reqFlares: Float32Array;
    coupledFlares: Float32Array;
  }
  let skirtRig: SkirtRig | null = null;

  // Procedural Right-Arm Mirror Phone-Holding Rig (poses Raiden's real VRM right arm, wrist, fingers & sleeves in mirror reflections)
  interface FingerGripSpec {
    bone: THREE.Bone;
    savedQ: THREE.Quaternion;
    gripQ: THREE.Quaternion;
  }
  interface PhoneArmRig {
    rightShoulder: THREE.Bone | null;
    rightArm: THREE.Bone;
    rightElbow: THREE.Bone;
    rightWrist: THREE.Bone;
    fingers: FingerGripSpec[];
    sleeveBones: THREE.Bone[];
    savedShoulderQ: THREE.Quaternion;
    savedArmQ: THREE.Quaternion;
    savedElbowQ: THREE.Quaternion;
    savedWristQ: THREE.Quaternion;
    savedSleeveQs: THREE.Quaternion[];
    shoulderTargetQ: THREE.Quaternion;
    isPosedForMirror: boolean;
  }
  let phoneArmRig: PhoneArmRig | null = null;

  // Procedural Smol-proportioned smartphone on Layer 1 (mirror-only, attached directly to Raiden's Right wrist bone)
  const mirrorPhoneGroup = new THREE.Group();
  mirrorPhoneGroup.name = 'RaidenMirrorPhone';
  mirrorPhoneGroup.visible = false;
  mirrorPhoneGroup.layers.set(1);

  const phoneBodyGeo = new THREE.BoxGeometry(0.056, 0.0072, 0.114);
  const phoneBodyMat = new THREE.MeshLambertMaterial({ color: linearHex(0x211530) });
  const phoneBodyMesh = new THREE.Mesh(phoneBodyGeo, phoneBodyMat);
  phoneBodyMesh.layers.set(1);
  mirrorPhoneGroup.add(phoneBodyMesh);

  // Subtle dark anime outline around phone body
  const phoneOutlineGeo = new THREE.BoxGeometry(0.0595, 0.0102, 0.1175);
  const phoneOutlineMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x261436),
    side: THREE.BackSide,
  });
  const phoneOutlineMesh = new THREE.Mesh(phoneOutlineGeo, phoneOutlineMat);
  phoneOutlineMesh.layers.set(1);
  mirrorPhoneGroup.add(phoneOutlineMesh);

  // Back camera island + dual lenses on +Y (mirror-facing back of smartphone)
  const camIslandGeo = new THREE.BoxGeometry(0.019, 0.0022, 0.032);
  const camIslandMat = new THREE.MeshLambertMaterial({ color: linearHex(0x32204a) });
  const camIslandMesh = new THREE.Mesh(camIslandGeo, camIslandMat);
  camIslandMesh.position.set(-0.014, 0.0044, -0.034);
  camIslandMesh.layers.set(1);
  mirrorPhoneGroup.add(camIslandMesh);

  const camLensGeo = new THREE.CylinderGeometry(0.0052, 0.0052, 0.0018, 12);
  const camLensMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x140c20) });
  const camRingGeo = new THREE.CylinderGeometry(0.0064, 0.0064, 0.0012, 12);
  const camRingMat = new THREE.MeshLambertMaterial({ color: linearHex(0xc9b0e8) });
  for (const lz of [-0.041, -0.027]) {
    const ring = new THREE.Mesh(camRingGeo, camRingMat);
    ring.position.set(-0.014, 0.0056, lz);
    ring.layers.set(1);
    mirrorPhoneGroup.add(ring);
    const lens = new THREE.Mesh(camLensGeo, camLensMat);
    lens.position.set(-0.014, 0.0061, lz);
    lens.layers.set(1);
    mirrorPhoneGroup.add(lens);
  }

  // Front lit Contacts screen on -Y (faces Raiden's eyes)
  const phoneFrontGeo = new THREE.PlaneGeometry(0.050, 0.104);
  const phoneFrontMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x6b478f),
    side: THREE.FrontSide,
  });
  const phoneFrontMesh = new THREE.Mesh(phoneFrontGeo, phoneFrontMat);
  phoneFrontMesh.position.set(0, -0.0039, 0);
  phoneFrontMesh.rotation.x = Math.PI * 0.5;
  phoneFrontMesh.layers.set(1);
  mirrorPhoneGroup.add(phoneFrontMesh);

  // Seated snugly in Raiden's Right wrist local frame (+X fingers, -Y palm normal, -Z thumb/up)
  mirrorPhoneGroup.position.set(0.046, -0.020, -0.020);
  mirrorPhoneGroup.rotation.y = -0.78;

  const _vArmP0 = new THREE.Vector3();
  const _vArmP1 = new THREE.Vector3();
  const _vArmCurDir = new THREE.Vector3();
  const _vArmTargetDir = new THREE.Vector3();
  const _qArmWorldDelta = new THREE.Quaternion();
  const _qArmParent = new THREE.Quaternion();
  const _qArmTargetLocal = new THREE.Quaternion();
  const _vWristX = new THREE.Vector3();
  const _vWristY = new THREE.Vector3();
  const _vWristZ = new THREE.Vector3();
  const _mWristBasis = new THREE.Matrix4();
  const _qWristTargetW = new THREE.Quaternion();
  const _qIdentity = new THREE.Quaternion();

  function updateBoneMatrixFast(bone: THREE.Object3D) {
    bone.updateMatrix();
    if (bone.parent) {
      bone.matrixWorld.multiplyMatrices(bone.parent.matrixWorld, bone.matrix);
    } else {
      bone.matrixWorld.copy(bone.matrix);
    }
  }

  function aimBoneDirBlended(
    bone: THREE.Bone,
    childBone: THREE.Bone,
    charDirX: number,
    charDirY: number,
    charDirZ: number,
    weight: number,
  ) {
    if (!bone.parent) return;
    // Fast O(1) local matrix updates (assumes bone.parent.matrixWorld is already current)
    updateBoneMatrixFast(bone);
    updateBoneMatrixFast(childBone);
    _vArmP0.setFromMatrixPosition(bone.matrixWorld);
    _vArmP1.setFromMatrixPosition(childBone.matrixWorld);
    _vArmCurDir.subVectors(_vArmP1, _vArmP0);
    if (_vArmCurDir.lengthSq() < 1e-10) return;
    _vArmCurDir.normalize();
    _vArmTargetDir
      .set(charDirX, charDirY, charDirZ)
      .normalize()
      .applyQuaternion(mitaBodyGroup.quaternion);
    _qArmWorldDelta.setFromUnitVectors(_vArmCurDir, _vArmTargetDir);
    bone.parent.getWorldQuaternion(_qArmParent);
    _qArmTargetLocal
      .copy(_qArmParent)
      .invert()
      .multiply(_qArmWorldDelta)
      .multiply(_qArmParent)
      .multiply(bone.quaternion);
    bone.quaternion.slerp(_qArmTargetLocal, weight);
    updateBoneMatrixFast(bone);
  }

  // Pre-allocated scratch math objects (zero per-frame GC)
  const _vP = new THREE.Vector3();
  const _vPrev = new THREE.Vector3();
  const _vMid = new THREE.Vector3();
  const _vLocal = new THREE.Vector3();
  const _vAxis = new THREE.Vector3();
  const _vUp = new THREE.Vector3(0, 1, 0);
  const _vLeft = new THREE.Vector3(1, 0, 0);
  const _vFwd = new THREE.Vector3(0, 0, 1);
  const _qParent = new THREE.Quaternion();
  const _qDelta = new THREE.Quaternion();
  const _qTmp = new THREE.Quaternion();
  const _mInvL = new THREE.Matrix4();
  const _mInvR = new THREE.Matrix4();

  function initHeadAndSkirtRigs(bRoot: THREE.Object3D) {
    bRoot.updateMatrixWorld(true);

    let chest: THREE.Bone | null = null;
    let neck2: THREE.Bone | null = null;
    let neck1: THREE.Bone | null = null;
    let headBone: THREE.Bone | null = null;
    let hips: THREE.Bone | null = null;
    let leftLeg: THREE.Bone | null = null;
    let leftKnee: THREE.Bone | null = null;
    let rightLeg: THREE.Bone | null = null;
    let rightShoulder: THREE.Bone | null = null;
    let rightArm: THREE.Bone | null = null;
    let rightElbow: THREE.Bone | null = null;
    let rightWrist: THREE.Bone | null = null;
    const rightBonesByName = new Map<string, THREE.Bone>();

    bRoot.traverse((o) => {
      if (!(o as THREE.Bone).isBone) return;
      const bone = o as THREE.Bone;
      // GLTFLoader sanitizes spaces to underscores (e.g. "Left leg" -> "Left_leg"), so normalize
      const bn = bone.name.toLowerCase().replace(/[\s_.+]+/g, '');
      rightBonesByName.set(bn, bone);
      if (bn === 'chest') chest = bone;
      else if (bn === 'neck2') neck2 = bone;
      else if (bn === 'neck1' || bn === 'neck') neck1 = bone;
      else if (bn === 'head') headBone = bone;
      else if (bn === 'hips') hips = bone;
      else if (bn === 'leftleg') leftLeg = bone;
      else if (bn === 'leftknee') leftKnee = bone;
      else if (bn === 'rightleg') rightLeg = bone;
      else if (bn === 'rightshoulder') rightShoulder = bone;
      else if (bn === 'rightarm') rightArm = bone;
      else if (bn === 'rightelbow') rightElbow = bone;
      else if (bn === 'rightwrist') rightWrist = bone;
    });

    if (rightArm && rightElbow && rightWrist) {
      const rArmBone = rightArm as THREE.Bone;
      const rElbowBone = rightElbow as THREE.Bone;
      const rWristBone = rightWrist as THREE.Bone;

      // Attach Layer-1 smartphone directly to Raiden's real VRM Right wrist bone so her hand grips it with zero seam
      rWristBone.add(mirrorPhoneGroup);

      // Right-hand phone-gripping finger curls (-Rz closes right fingers around palm -Y)
      const gripSpecs: Array<[string, number, number, number]> = [
        ['indexfinger1r', 0, 0.04, -0.44],
        ['indexfinger2r', 0, 0, -0.62],
        ['indexfinger3r', 0, 0, -0.48],
        ['middlefinger1r', 0, 0.02, -0.48],
        ['middlefinger2r', 0, 0, -0.68],
        ['middlefinger3r', 0, 0, -0.52],
        ['ringfinger1r', 0, -0.02, -0.50],
        ['ringfinger2r', 0, 0, -0.70],
        ['ringfinger3r', 0, 0, -0.54],
        ['littlefinger1r', 0, -0.05, -0.52],
        ['littlefinger2r', 0, 0, -0.68],
        ['littlefinger3r', 0, 0, -0.50],
        ['thumb1r', 0.12, -0.42, -0.24],
        ['thumb2r', 0.08, -0.32, -0.20],
        ['thumb3r', 0.04, -0.18, -0.14],
      ];
      const fingers: FingerGripSpec[] = [];
      const tmpEuler = new THREE.Euler();
      for (const [key, rx, ry, rz] of gripSpecs) {
        const fb = rightBonesByName.get(key);
        if (fb) {
          tmpEuler.set(rx, ry, rz, 'XYZ');
          fingers.push({
            bone: fb,
            savedQ: new THREE.Quaternion(),
            gripQ: new THREE.Quaternion().setFromEuler(tmpEuler),
          });
        }
      }

      const sleeveBones = ['sleevebra31', 'sleevebra32', 'sleevebra41', 'sleevebra42']
        .map((k) => rightBonesByName.get(k))
        .filter((b): b is THREE.Bone => !!b);

      phoneArmRig = {
        rightShoulder,
        rightArm: rArmBone,
        rightElbow: rElbowBone,
        rightWrist: rWristBone,
        fingers,
        sleeveBones,
        savedShoulderQ: new THREE.Quaternion(),
        savedArmQ: new THREE.Quaternion(),
        savedElbowQ: new THREE.Quaternion(),
        savedWristQ: new THREE.Quaternion(),
        savedSleeveQs: sleeveBones.map(() => new THREE.Quaternion()),
        shoulderTargetQ: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.08, 0.16, 0.06, 'XYZ')),
        isPosedForMirror: false,
      };
    }

    if (headBone || neck1 || neck2) {
      const ch = chest as THREE.Bone | null;
      const n2 = neck2 as THREE.Bone | null;
      const n1 = neck1 as THREE.Bone | null;
      const hb = headBone as THREE.Bone | null;
      const rawJoints: Array<[THREE.Bone | null, number, number, number]> = n2
        ? [
            [ch, 0.11, 0.16, 0.15],
            [n2, 0.22, 0.24, 0.22],
            [n1, 0.24, 0.24, 0.23],
            [hb, 0.43, 0.36, 0.40],
          ]
        : [
            [ch, 0.14, 0.18, 0.16],
            [n1, 0.38, 0.38, 0.36],
            [hb, 0.48, 0.44, 0.48],
          ];
      const joints: Array<[THREE.Bone, number, number, number]> = [];
      for (let i = 0; i < rawJoints.length; i++) {
        const [b, pw, yw, rw] = rawJoints[i];
        if (b) joints.push([b, pw, yw, rw]);
      }
      headRig = {
        chest: ch,
        neck2: n2,
        neck1: n1,
        head: hb,
        chestRestQ: ch ? ch.quaternion.clone() : new THREE.Quaternion(),
        savedChestQ: ch ? ch.quaternion.clone() : new THREE.Quaternion(),
        hasSavedChestQ: false,
        neck2RestQ: n2 ? n2.quaternion.clone() : new THREE.Quaternion(),
        neck1RestQ: n1 ? n1.quaternion.clone() : new THREE.Quaternion(),
        headRestQ: hb ? hb.quaternion.clone() : new THREE.Quaternion(),
        joints,
      };
    }

    if (hips && leftLeg && leftKnee && rightLeg) {
      const hipsBone = hips as THREE.Bone;
      const lLegBone = leftLeg as THREE.Bone;
      const lKneeBone = leftKnee as THREE.Bone;
      const rLegBone = rightLeg as THREE.Bone;

      const hipsPos = new THREE.Vector3();
      hipsBone.getWorldPosition(hipsPos);
      const invLRest = lLegBone.matrixWorld.clone().invert();
      const invRRest = rLegBone.matrixWorld.clone().invert();
      const kneeLocal = new THREE.Vector3();
      lKneeBone.getWorldPosition(kneeLocal).applyMatrix4(invLRest);
      const legLocalLen = Math.max(0.1, Math.abs(kneeLocal.y));

      const downVec = new THREE.Vector3(0, -1, 0);
      const segPos = new THREE.Vector3();
      const chains: SkirtChain[] = [];

      for (let i = 0; i < hipsBone.children.length; i++) {
        const child = hipsBone.children[i];
        if (!child.name.toLowerCase().includes('skirt')) continue;
        const bones: THREE.Object3D[] = [];
        const restQs: THREE.Quaternion[] = [];
        let cur: THREE.Object3D | undefined = child;
        while (cur) {
          bones.push(cur);
          restQs.push(cur.quaternion.clone());
          cur = cur.children[0];
        }
        if (bones.length < 4) continue;

        // Use real hem bone (bones[3]) rather than phantom End_end 6cm below skirt
        const tipPos = new THREE.Vector3();
        bones[3].getWorldPosition(tipPos);
        const outDir = new THREE.Vector3(tipPos.x - hipsPos.x, 0, tipPos.z - hipsPos.z).normalize();
        const hingeW = new THREE.Vector3().crossVectors(downVec, outDir).normalize();

        // Precompute outward drape hinge axis in each active bone's parent-local space
        const localHingeAxes: THREE.Vector3[] = [];
        for (let b = 0; b < 3; b++) {
          const parentObj = bones[b].parent;
          const pq = new THREE.Quaternion();
          if (parentObj) parentObj.getWorldQuaternion(pq);
          localHingeAxes.push(hingeW.clone().applyQuaternion(pq.invert()).normalize());
        }

        const angle = Math.atan2(outDir.x, outDir.z);
        const isOuterSide = Math.abs(Math.sin(angle)) > 0.88;

        // Record each real skirt segment's bind-pose elliptical thigh clearance so idle stays sleek
        const restPads: [number, number, number] = [0, 0, 0];
        for (let s = 1; s <= 3; s++) {
          bones[s].getWorldPosition(segPos);
          const c = Math.min(
            thighEllipseClearance(segPos, invLRest, legLocalLen),
            thighEllipseClearance(segPos, invRRest, legLocalLen),
          );
          restPads[s - 1] = Math.max(-0.001, Math.min(0, c));
        }

        chains.push({
          bones,
          restQs,
          localHingeAxes,
          restPads,
          angle,
          isOuterSide,
          currentFlare: 0.0,
          flareVel: 0,
        });
      }

      // Sort circularly around the waist for smooth neighbor pleat coupling
      chains.sort((a, b) => a.angle - b.angle);
      if (chains.length > 0) {
        skirtRig = {
          hips: hipsBone,
          leftLeg: lLegBone,
          rightLeg: rLegBone,
          legLocalLen,
          chains,
          reqFlares: new Float32Array(chains.length),
          coupledFlares: new Float32Array(chains.length),
        };
      }
    }
  }

  function applyWorldAxisBoneRotationFast(
    bone: THREE.Object3D,
    worldAxis: THREE.Vector3,
    angle: number,
  ) {
    if (Math.abs(angle) < 1e-5) return;
    _vAxis.copy(worldAxis).applyQuaternion(_qParent).normalize();
    _qDelta.setFromAxisAngle(_vAxis, angle);
    bone.quaternion.premultiply(_qDelta);
  }

  function updateHeadRig(
    step: number,
    targetPitch: number,
    targetYaw: number,
    targetRoll: number,
    bobPhase: number,
    bobAmp: number,
  ) {
    if (!headRig) return;

    const smoothK = 1.0 - Math.exp(-step * 15.0);
    const clampedPitch = Math.max(-0.85, Math.min(0.75, targetPitch));
    const clampedYaw = Math.max(-1.05, Math.min(1.05, targetYaw));
    const clampedRoll = Math.max(-0.14, Math.min(0.14, targetRoll));

    smoothHeadPitch += (clampedPitch - smoothHeadPitch) * smoothK;
    smoothHeadYaw += (clampedYaw - smoothHeadYaw) * smoothK;
    smoothHeadRoll += (clampedRoll - smoothHeadRoll) * smoothK;

    // Subtle organic walk nod & micro-sway when moving around
    const walkPitch = Math.sin(bobPhase * 2.0) * 0.022 * bobAmp;
    const walkRoll = Math.cos(bobPhase) * 0.024 * bobAmp;
    const totalPitch = smoothHeadPitch + walkPitch;
    const totalYaw = smoothHeadYaw;
    const totalRoll = smoothHeadRoll + walkRoll;

    // Save clean AnimationMixer chest quaternion before layering procedural look rotation,
    // and reset non-animated neck/head bones to rest pose
    if (headRig.chest) {
      headRig.savedChestQ.copy(headRig.chest.quaternion);
      headRig.hasSavedChestQ = true;
    }
    if (headRig.neck2) headRig.neck2.quaternion.copy(headRig.neck2RestQ);
    if (headRig.neck1) headRig.neck1.quaternion.copy(headRig.neck1RestQ);
    if (headRig.head) headRig.head.quaternion.copy(headRig.headRestQ);

    // Character-space axes transformed into world space via mitaBodyGroup's Y rotation
    const bodyQ = mitaBodyGroup.quaternion;
    const yawAxisW = _vUp; // World +Y (mitaBodyGroup only rotates around Y)
    // Pitch axis is Mita's +X (left), rotated by current head yaw so looking up/down stays level
    const pitchAxisW = _vLeft.set(1, 0, 0).applyQuaternion(bodyQ);
    pitchAxisW.applyAxisAngle(yawAxisW, totalYaw * 0.65);
    // Roll axis is Mita's +Z (forward), rotated by head yaw
    const rollAxisW = _vFwd.set(0, 0, 1).applyQuaternion(bodyQ);
    rollAxisW.applyAxisAngle(yawAxisW, totalYaw * 0.65);

    const joints = headRig.joints;
    for (let i = 0; i < joints.length; i++) {
      const [bone, pw, yw, rw] = joints[i];
      if (!bone.parent) continue;
      bone.parent.getWorldQuaternion(_qParent);
      _qParent.invert();
      applyWorldAxisBoneRotationFast(bone, yawAxisW, totalYaw * yw);
      applyWorldAxisBoneRotationFast(bone, pitchAxisW, -totalPitch * pw);
      applyWorldAxisBoneRotationFast(bone, rollAxisW, totalRoll * rw);
      updateBoneMatrixFast(bone);
    }
  }

  function applySkirtChainFlare(chain: SkirtChain, flare: number, hemFlutter: number) {
    // Hip-hinged gravity drape: upper/mid segments glide cleanly along the thigh tangent
    // while the lower hem gently counter-drapes downward with gravity instead of lifting up
    const w0 = 0.56;
    const w1 = 0.52;
    const w2 = -0.08;
    _qTmp.setFromAxisAngle(chain.localHingeAxes[0], flare * w0);
    chain.bones[0].quaternion.copy(_qTmp).multiply(chain.restQs[0]);
    _qTmp.setFromAxisAngle(chain.localHingeAxes[1], flare * w1 + hemFlutter * 0.35);
    chain.bones[1].quaternion.copy(_qTmp).multiply(chain.restQs[1]);
    _qTmp.setFromAxisAngle(chain.localHingeAxes[2], flare * w2 + hemFlutter * 0.65);
    chain.bones[2].quaternion.copy(_qTmp).multiply(chain.restQs[2]);
    // Linear 4-bone chain update (O(4) vs recursive updateMatrixWorld(true))
    updateBoneMatrixFast(chain.bones[0]);
    updateBoneMatrixFast(chain.bones[1]);
    updateBoneMatrixFast(chain.bones[2]);
    updateBoneMatrixFast(chain.bones[3]);
  }

  // Exact leg-local anatomical elliptical thigh capsule signed clearance (negative = inside thigh)
  // Left_leg/Right_leg local axes: +Y = down thigh, X = front/back, Z = left/right
  function thighEllipseClearance(
    worldPt: THREE.Vector3,
    invLegMat: THREE.Matrix4,
    legLocalLen: number,
  ): number {
    _vLocal.copy(worldPt).applyMatrix4(invLegMat);
    const t = _vLocal.y / legLocalLen;
    if (t < 0.04 || t > 0.72) return 999;
    const cx = -0.008 + 0.008 * t;
    // Fitted to Body.002 thigh mesh + 6mm ink outline clearance (rx front/back, rz side)
    const rx = 0.116 - 0.028 * t;
    const rz = 0.084 - 0.022 * t;
    const eDist = Math.hypot((_vLocal.x - cx) / rx, _vLocal.z / rz);
    return (eDist - 1.0) * (rx + rz) * 0.5 * 0.8675;
  }

  function skirtChainMinClearance(
    chain: SkirtChain,
    invL: THREE.Matrix4,
    invR: THREE.Matrix4,
    legLocalLen: number,
  ): number {
    let minC = 999;
    // Check both real bone nodes (1, 2, 3) and segment midpoints so thighs never poke between joints
    for (let s = 1; s <= 3; s++) {
      chain.bones[s].getWorldPosition(_vP);
      const thr = chain.restPads[s - 1];
      const cNode =
        Math.min(
          thighEllipseClearance(_vP, invL, legLocalLen),
          thighEllipseClearance(_vP, invR, legLocalLen),
        ) - thr;
      if (cNode < minC) minC = cNode;

      if (s >= 2) {
        chain.bones[s - 1].getWorldPosition(_vPrev);
        _vMid.lerpVectors(_vPrev, _vP, 0.5);
        const midThr = Math.min(chain.restPads[s - 2], thr);
        const cMid =
          Math.min(
            thighEllipseClearance(_vMid, invL, legLocalLen),
            thighEllipseClearance(_vMid, invR, legLocalLen),
          ) - midThr;
        if (cMid < minC) minC = cMid;
      }
    }
    return minC;
  }

  const _prevLegLElems = new Float32Array(16);
  const _prevLegRElems = new Float32Array(16);
  let skirtPrevValid = false;
  let skirtSettled = false;

  function matrixElementsMatch(
    matElems: number[],
    prevElems: Float32Array,
  ): boolean {
    for (let i = 0; i < 16; i++) {
      if (Math.abs(matElems[i] - prevElems[i]) > 1e-5) {
        return false;
      }
    }
    return true;
  }

  function writeMatrixElements(matElems: number[], targetElems: Float32Array) {
    for (let i = 0; i < 16; i++) {
      targetElems[i] = matElems[i];
    }
  }

  function updateSkirtRig(
    step: number,
    moveFwd: number,
    moveRight: number,
    yawVel: number,
    bobPhase: number,
    bobAmp: number,
  ) {
    if (!skirtRig) return;
    const { leftLeg, rightLeg, legLocalLen, chains, reqFlares, coupledFlares } = skirtRig;

    // updateRaidenLocomotion already updated hips & leg world transforms via mitaBodyGroup.updateMatrixWorld(true);
    // updateHeadRig / updateRaidenBraidGravity only touch upper spine/neck/head/braid bones.
    if (!raidenLocoRig) {
      mitaBodyGroup.updateMatrixWorld(true);
    }

    const turnFlutter = Math.min(0.045, Math.abs(yawVel) * 0.018);
    const speedMag = Math.min(1.0, Math.hypot(moveFwd, moveRight));
    const isMotionIdle = bobAmp < 1e-4 && speedMag < 1e-4 && turnFlutter < 1e-5;

    if (
      skirtSettled &&
      skirtPrevValid &&
      isMotionIdle &&
      matrixElementsMatch(leftLeg.matrixWorld.elements, _prevLegLElems) &&
      matrixElementsMatch(rightLeg.matrixWorld.elements, _prevLegRElems)
    ) {
      return;
    }

    _mInvL.copy(leftLeg.matrixWorld).invert();
    _mInvR.copy(rightLeg.matrixWorld).invert();

    const n = chains.length;

    // 1. Solve minimum hip-hinged drape angle per chain against anatomical thigh ellipses
    for (let i = 0; i < n; i++) {
      const chain = chains[i];
      applySkirtChainFlare(chain, 0.0, 0);
      if (skirtChainMinClearance(chain, _mInvL, _mInvR, legLocalLen) >= 0) {
        reqFlares[i] = 0.0;
      } else {
        let lo = 0.0;
        let hi = 0.62;
        for (let iter = 0; iter < 8; iter++) {
          const mid = (lo + hi) * 0.5;
          applySkirtChainFlare(chain, mid, 0);
          if (skirtChainMinClearance(chain, _mInvL, _mInvR, legLocalLen) < 0) lo = mid;
          else hi = mid;
        }
        reqFlares[i] = hi;
      }
    }

    // 2. Gentle single-pass circular neighbor coupling so adjacent pleats flow naturally without ballooning
    for (let i = 0; i < n; i++) {
      const prev = reqFlares[(i + n - 1) % n];
      const next = reqFlares[(i + 1) % n];
      const cw = chains[i].isOuterSide ? 0.18 : 0.48;
      coupledFlares[i] = Math.max(reqFlares[i], prev * cw, next * cw);
    }

    // 3. Crisp spring-damper settling with hard thigh-collision floor and restrained trailing sway
    let allSettled = isMotionIdle;

    for (let i = 0; i < n; i++) {
      const chain = chains[i];
      const sideScale = chain.isOuterSide ? 0.2 : 1.0;
      const dirDot = -Math.cos(chain.angle) * moveFwd + Math.sin(chain.angle) * moveRight;
      const airLift = (Math.max(0, dirDot) * 0.022 * speedMag + turnFlutter * 0.6) * sideScale;
      const walkRipple = Math.sin(bobPhase + chain.angle * 2.0) * 0.008 * bobAmp * sideScale;
      const targetFlare = coupledFlares[i] + airLift;

      const kSpring = 155.0;
      const kDamp = 22.0;
      const acc = (targetFlare - chain.currentFlare) * kSpring - chain.flareVel * kDamp;
      chain.flareVel += acc * step;
      chain.currentFlare += chain.flareVel * step;

      if (chain.currentFlare < coupledFlares[i]) {
        chain.currentFlare = coupledFlares[i];
        if (chain.flareVel < 0) chain.flareVel = 0;
      }
      if (chain.currentFlare > 0.65) {
        chain.currentFlare = 0.65;
        chain.flareVel = 0;
      }

      if (
        allSettled &&
        (Math.abs(chain.flareVel) >= 1e-4 || Math.abs(targetFlare - chain.currentFlare) >= 1e-4)
      ) {
        allSettled = false;
      }

      applySkirtChainFlare(
        chain,
        chain.currentFlare,
        Math.max(0, walkRipple + turnFlutter * 0.2 * sideScale),
      );
    }

    if (allSettled) {
      writeMatrixElements(leftLeg.matrixWorld.elements, _prevLegLElems);
      writeMatrixElements(rightLeg.matrixWorld.elements, _prevLegRElems);
      skirtPrevValid = true;
      skirtSettled = true;
    } else {
      skirtSettled = false;
    }
  }

  // Morph-target eyelid blink controller (drives VRM Eyes_Blink blendshape)
  interface BlinkTarget {
    mesh: THREE.SkinnedMesh;
    index: number;
  }
  const blinkTargets: BlinkTarget[] = [];
  let blinkCooldown = 2.6;
  let blinkTimer = -1;
  let blinkDoubleQueued = false;

  function updateBlink(step: number) {
    if (blinkTargets.length === 0) return;
    let blinkWeight = 0;
    if (blinkTimer >= 0) {
      blinkTimer += step;
      const dur = 0.165;
      if (blinkTimer >= dur) {
        blinkTimer = -1;
        if (blinkDoubleQueued) {
          blinkDoubleQueued = false;
          blinkCooldown = 0.11;
        } else {
          blinkCooldown = 2.6 + Math.random() * 2.8;
        }
      } else {
        const u = blinkTimer / dur;
        // Fast close (0..0.4), brief hold, soft open (0.4..1.0)
        blinkWeight = u < 0.4 ? Math.sin((u / 0.4) * Math.PI * 0.5) : Math.cos(((u - 0.4) / 0.6) * Math.PI * 0.5);
      }
    } else {
      blinkCooldown -= step;
      if (blinkCooldown <= 0) {
        blinkTimer = 0;
        blinkDoubleQueued = Math.random() < 0.22;
      }
    }
    for (let i = 0; i < blinkTargets.length; i++) {
      const bt = blinkTargets[i];
      if (bt.mesh.morphTargetInfluences) {
        bt.mesh.morphTargetInfluences[bt.index] = blinkWeight;
      }
    }
  }

  interface RaidenLocomotionRig {
    hips: THREE.Bone;
    hipsRestY: number;
    spine: THREE.Bone | null;
    chest: THREE.Bone | null;
    leftShoulder: THREE.Bone | null;
    rightShoulder: THREE.Bone | null;
    leftLeg: THREE.Bone | null;
    leftKnee: THREE.Bone | null;
    leftAnkle: THREE.Bone | null;
    rightLeg: THREE.Bone | null;
    rightKnee: THREE.Bone | null;
    rightAnkle: THREE.Bone | null;
    leftArm: THREE.Bone | null;
    leftElbow: THREE.Bone | null;
    leftWrist: THREE.Bone | null;
    rightArm: THREE.Bone | null;
    rightElbow: THREE.Bone | null;
    rightWrist: THREE.Bone | null;
    // Gravity-draped cloth & braid bone pairs [bone, childBone]
    sleeveR1: [THREE.Bone, THREE.Bone] | null;
    sleeveR1Mid: [THREE.Bone, THREE.Bone] | null;
    sleeveR2: [THREE.Bone, THREE.Bone] | null;
    sleeveR2Mid: [THREE.Bone, THREE.Bone] | null;
    sleeveL: [THREE.Bone, THREE.Bone] | null;
    sleeveLMid: [THREE.Bone, THREE.Bone] | null;
    braidChain: Array<[THREE.Bone, THREE.Bone]>;
    // Front/side/back kimono skirt hems
    hemFL: THREE.Bone | null;
    hemFR: THREE.Bone | null;
    skirtSL: THREE.Bone | null;
    skirtSR: THREE.Bone | null;
    hemBL: THREE.Bone[];
    hemBR: THREE.Bone[];
    bowBack: THREE.Bone | null;
  }
  let raidenLocoRig: RaidenLocomotionRig | null = null;
  let idleTimeAcc = 0;

  function applyRelaxedVrmFingers(byName: Map<string, THREE.Bone>) {
    const fingerCurles: Array<[string, number, number]> = [
      ['indexfinger1', 0.22, 0],
      ['indexfinger2', 0.28, 0],
      ['indexfinger3', 0.18, 0],
      ['middlefinger1', 0.26, 0],
      ['middlefinger2', 0.32, 0],
      ['middlefinger3', 0.20, 0],
      ['ringfinger1', 0.30, 0],
      ['ringfinger2', 0.36, 0],
      ['ringfinger3', 0.22, 0],
      ['littlefinger1', 0.34, 0],
      ['littlefinger2', 0.40, 0],
      ['littlefinger3', 0.24, 0],
      ['thumb1', 0.12, 0.24],
      ['thumb2', 0.08, 0.18],
      ['thumb3', 0.06, 0.10],
    ];
    for (const [base, zCurl, yCurl] of fingerCurles) {
      const bl = byName.get(`${base}l`);
      if (bl) bl.rotation.set(0, yCurl, zCurl);
      const br = byName.get(`${base}r`);
      if (br) br.rotation.set(0, -yCurl, -zCurl);
    }
  }

  function bindRaidenEmbeddedRig(bRoot: THREE.Object3D) {
    const byName = new Map<string, THREE.Bone>();
    bRoot.traverse((o) => {
      if ((o as THREE.Bone).isBone) {
        const b = o as THREE.Bone;
        byName.set(b.name.toLowerCase().replace(/[\s_.+]+/g, ''), b);
      }
    });
    const hips = byName.get('hips');
    if (!hips) return;

    applyRelaxedVrmFingers(byName);

    const pair = (aKey: string, bKey: string): [THREE.Bone, THREE.Bone] | null => {
      const a = byName.get(aKey);
      const b = byName.get(bKey);
      return a && b ? [a, b] : null;
    };

    const braidChain: Array<[THREE.Bone, THREE.Bone]> = [];
    const braidKeys = [
      ['hairblb01', 'hairblb02'],
      ['hairblb02', 'hairblb03'],
      ['hairblb03', 'hairblb04'],
      ['hairblb04', 'hairblb05'],
      ['hairblb05', 'hairblb06'],
    ];
    for (const [a, b] of braidKeys) {
      const p = pair(a, b);
      if (p) braidChain.push(p);
    }

    const hemBL = ['hemblc11', 'hemblc12', 'hemblc13', 'hemblc14']
      .map((k) => byName.get(k))
      .filter((b): b is THREE.Bone => !!b);
    const hemBR = ['hembrc11', 'hembrc12', 'hembrc13', 'hembrc14']
      .map((k) => byName.get(k))
      .filter((b): b is THREE.Bone => !!b);

    raidenLocoRig = {
      hips,
      hipsRestY: hips.position.y,
      spine: byName.get('spine') ?? null,
      chest: byName.get('chest') ?? null,
      leftShoulder: byName.get('leftshoulder') ?? null,
      rightShoulder: byName.get('rightshoulder') ?? null,
      leftLeg: byName.get('leftleg') ?? null,
      leftKnee: byName.get('leftknee') ?? null,
      leftAnkle: byName.get('leftankle') ?? null,
      rightLeg: byName.get('rightleg') ?? null,
      rightKnee: byName.get('rightknee') ?? null,
      rightAnkle: byName.get('rightankle') ?? null,
      leftArm: byName.get('leftarm') ?? null,
      leftElbow: byName.get('leftelbow') ?? null,
      leftWrist: byName.get('leftwrist') ?? null,
      rightArm: byName.get('rightarm') ?? null,
      rightElbow: byName.get('rightelbow') ?? null,
      rightWrist: byName.get('rightwrist') ?? null,
      sleeveR1: pair('sleevebra31', 'sleevebra32'),
      sleeveR1Mid: pair('sleevebra32', 'sleevebra33'),
      sleeveR2: pair('sleevebra41', 'sleevebra42'),
      sleeveR2Mid: pair('sleevebra42', 'sleevebra43'),
      sleeveL: pair('sleevesla21', 'sleevebla21'),
      sleeveLMid: pair('sleevebla21', 'sleevebla22'),
      braidChain,
      hemFL: byName.get('hemflc01') ?? null,
      hemFR: byName.get('hemfrc01') ?? null,
      skirtSL: byName.get('skirtsla01') ?? null,
      skirtSR: byName.get('skirtsra01') ?? null,
      hemBL,
      hemBR,
      bowBack: byName.get('bowknotbcba01') ?? null,
    };
  }

  function createRaidenAnimeCelMaterial(
    map: THREE.Texture | null,
    profile: 'face' | 'hair' | 'gold' | 'kimono',
  ): THREE.MeshLambertMaterial {
    const mat = new THREE.MeshLambertMaterial({
      map,
      color: linearHex(0xffffff),
      side: THREE.DoubleSide,
    });

    // Strictly energy-conserving anime cel shading scaled by real room lighting (never self-illuminates or glows)
    const cfg =
      profile === 'face'
        ? {
            shadowTint: 'vec3(0.86, 0.80, 0.85)',
            litTint: 'vec3(1.00, 0.99, 0.98)',
            rampLo: '-0.25',
            rampHi: '0.45',
            rimCol: 'vec3(0.95, 0.90, 0.93)',
            rimStrength: '0.0',
            specPow: '16.0',
            specStrength: '0.0',
          }
        : profile === 'hair'
          ? {
              shadowTint: 'vec3(0.70, 0.64, 0.80)',
              litTint: 'vec3(1.02, 1.00, 1.03)',
              rampLo: '-0.14',
              rampHi: '0.32',
              rimCol: 'vec3(0.88, 0.80, 0.96)',
              rimStrength: '0.07',
              specPow: '26.0',
              specStrength: '0.09',
            }
          : profile === 'gold'
            ? {
                shadowTint: 'vec3(0.72, 0.64, 0.56)',
                litTint: 'vec3(1.04, 1.01, 0.94)',
                rampLo: '-0.18',
                rampHi: '0.28',
                rimCol: 'vec3(0.96, 0.90, 0.78)',
                rimStrength: '0.08',
                specPow: '28.0',
                specStrength: '0.14',
              }
            : {
                shadowTint: 'vec3(0.72, 0.67, 0.80)',
                litTint: 'vec3(1.01, 1.00, 1.01)',
                rampLo: '-0.15',
                rampHi: '0.34',
                rimCol: 'vec3(0.92, 0.86, 0.98)',
                rimStrength: '0.05',
                specPow: '20.0',
                specStrength: '0.05',
              };

    mat.customProgramCacheKey = () => `raiden_anime_cel_${profile}_v4`;
    mat.onBeforeCompile = (shader) => {
      // Negative mipmap LOD bias (-0.45) preserves crisp anime linework & brocade with zero UV seam haloing
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
          vec4 sampledDiffuseColor = texture2D( map, vMapUv, -0.45 );
          #ifdef DECODE_VIDEO_TEXTURE
            sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );
          #endif
          diffuseColor *= sampledDiffuseColor;
        #endif`,
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `{
          vec3 N = normalize( normal );
          vec3 V = normalize( vViewPosition );
          vec3 L = normalize( vec3( 0.42, 0.72, 0.55 ) );
          float cel = smoothstep( ${cfg.rampLo}, ${cfg.rampHi}, dot( N, L ) );
          vec3 celMul = mix( ${cfg.shadowTint}, ${cfg.litTint}, cel );

          // Anchor cel contrast, specular, and rim directly to real bedroom illumination so she never glows
          vec3 baseLit = outgoingLight;
          float roomLum = dot( baseLit, vec3( 0.299, 0.587, 0.114 ) );

          vec3 H = normalize( L + V );
          float spec = pow( max( 0.0, dot( N, H ) ), ${cfg.specPow} ) * ${cfg.specStrength} * cel * roomLum;

          float fres = pow( clamp( 1.0 - max( 0.0, dot( N, V ) ), 0.0, 1.0 ), 3.4 );
          vec3 rim = ${cfg.rimCol} * ( fres * ${cfg.rimStrength} * roomLum );

          outgoingLight = mix( baseLit, baseLit * celMul, 0.62 ) + rim + vec3( spec );
        }
        #include <opaque_fragment>`,
      );
    };
    return mat;
  }

  function updateRaidenLocomotion(
    step: number,
    bobPhase: number,
    bobAmp: number,
    dirSign: number,
    yawVel: number,
    normRight: number,
  ) {
    if (!raidenLocoRig) return;
    idleTimeAcc += step;

    const breathe = Math.sin(idleTimeAcc * 2.05);
    const stride = Math.sin(bobPhase) * dirSign;
    const strideCos = Math.cos(bobPhase);

    // Note: VRM 0.0 local space has Front = -Z, Left = -X, Right = +X (bRoot is rotated Y=PI to face +Z).
    // With default Euler 'XYZ' (R = Rx * Ry * Rz):
    //   +Rx swings a downward limb FORWARD (-Z), -Rx swings it BACKWARD (+Z).
    //   +Rz lowers Left arm (-X -> -Y), -Rz lowers Right arm (+X -> -Y).

    // Subtle idle breathing + natural pelvis sway and torso counter-rotation
    raidenLocoRig.hips.position.y =
      raidenLocoRig.hipsRestY + Math.abs(strideCos) * 0.011 * bobAmp;
    raidenLocoRig.hips.rotation.set(
      -0.014 * bobAmp,
      stride * 0.045 * bobAmp,
      -strideCos * 0.018 * bobAmp + normRight * 0.022 * bobAmp,
    );
    if (raidenLocoRig.spine) {
      raidenLocoRig.spine.rotation.set(
        -breathe * 0.008 * (1 - 0.5 * bobAmp) - 0.012 * bobAmp,
        -stride * 0.03 * bobAmp,
        strideCos * 0.01 * bobAmp,
      );
    }
    if (raidenLocoRig.chest) {
      raidenLocoRig.chest.rotation.set(
        -breathe * 0.011 * (1 - 0.5 * bobAmp) - 0.015 * bobAmp,
        -stride * 0.038 * bobAmp,
        strideCos * 0.012 * bobAmp,
      );
      if (headRig) {
        headRig.savedChestQ.copy(raidenLocoRig.chest.quaternion);
        headRig.hasSavedChestQ = true;
      }
    }

    // Symmetrical walking leg, knee, and ankle gait cycle (+Rx = swing forward, -Rx knee = bend back)
    const legSwing = 0.34 * bobAmp;
    const strafeRoll = -normRight * 0.05 * bobAmp;
    const lLegPitch = stride * legSwing;
    const rLegPitch = -stride * legSwing;
    if (raidenLocoRig.leftLeg) {
      raidenLocoRig.leftLeg.rotation.set(lLegPitch, 0, strafeRoll);
    }
    if (raidenLocoRig.rightLeg) {
      raidenLocoRig.rightLeg.rotation.set(rLegPitch, 0, strafeRoll);
    }

    const lKneeBend = Math.max(0, -Math.sin(bobPhase - 0.55)) * 0.44 * bobAmp;
    const rKneeBend = Math.max(0, Math.sin(bobPhase - 0.55)) * 0.44 * bobAmp;
    if (raidenLocoRig.leftKnee) raidenLocoRig.leftKnee.rotation.set(-lKneeBend, 0, 0);
    if (raidenLocoRig.rightKnee) raidenLocoRig.rightKnee.rotation.set(-rKneeBend, 0, 0);

    const lAnkleFlex = (stride * 0.12 - Math.max(0, -Math.sin(bobPhase - 0.85)) * 0.15) * bobAmp;
    const rAnkleFlex = (-stride * 0.12 - Math.max(0, Math.sin(bobPhase - 0.85)) * 0.15) * bobAmp;
    if (raidenLocoRig.leftAnkle) raidenLocoRig.leftAnkle.rotation.set(lAnkleFlex, 0, 0);
    if (raidenLocoRig.rightAnkle) raidenLocoRig.rightAnkle.rotation.set(rAnkleFlex, 0, 0);

    // Convert VRM T-pose arms smoothly to natural relaxed idle + symmetrical walking counter-swing
    const armSway = Math.min(0.045, Math.abs(yawVel) * 0.012);
    const armDrop = 1.12; // lowers horizontal T-pose arms gracefully down to her sides
    if (raidenLocoRig.leftShoulder) {
      raidenLocoRig.leftShoulder.rotation.set(0, 0, 0.08 + breathe * 0.008);
    }
    if (raidenLocoRig.rightShoulder) {
      raidenLocoRig.rightShoulder.rotation.set(0, 0, -0.08 - breathe * 0.008);
    }

    const lArmPitch = 0.04 + breathe * 0.01 - stride * 0.22 * bobAmp;
    const rArmPitch = 0.04 + breathe * 0.01 + stride * 0.22 * bobAmp;
    if (raidenLocoRig.leftArm) {
      raidenLocoRig.leftArm.rotation.set(
        lArmPitch,
        0,
        armDrop - 0.02 * bobAmp - armSway,
      );
    }
    if (raidenLocoRig.leftElbow) {
      raidenLocoRig.leftElbow.rotation.set(
        0.04,
        -0.16 - Math.max(0, -stride) * 0.16 * bobAmp,
        0.08,
      );
    }
    if (raidenLocoRig.leftWrist) {
      raidenLocoRig.leftWrist.rotation.set(0, -breathe * 0.02, -0.05 + stride * 0.04 * bobAmp);
    }

    if (raidenLocoRig.rightArm) {
      raidenLocoRig.rightArm.rotation.set(
        rArmPitch,
        0,
        -armDrop + 0.02 * bobAmp + armSway,
      );
    }
    if (raidenLocoRig.rightElbow) {
      raidenLocoRig.rightElbow.rotation.set(
        0.04,
        0.16 + Math.max(0, stride) * 0.16 * bobAmp,
        -0.08,
      );
    }
    if (raidenLocoRig.rightWrist) {
      raidenLocoRig.rightWrist.rotation.set(0, breathe * 0.02, 0.05 - stride * 0.04 * bobAmp);
    }

    // Soft kimono front, side, and back skirt hem motion (prevents thigh clipping!)
    const turnSway = Math.max(-0.2, Math.min(0.2, -yawVel * 0.04));
    if (raidenLocoRig.hemFL) {
      raidenLocoRig.hemFL.rotation.set(
        0.04 + Math.max(0, lLegPitch) * 1.1 + 0.03 * bobAmp,
        0,
        -turnSway * 0.25,
      );
    }
    if (raidenLocoRig.hemFR) {
      raidenLocoRig.hemFR.rotation.set(
        0.04 + Math.max(0, rLegPitch) * 1.1 + 0.03 * bobAmp,
        0,
        -turnSway * 0.25,
      );
    }
    if (raidenLocoRig.skirtSL) {
      raidenLocoRig.skirtSL.rotation.set(0, 0, -0.04 - Math.abs(stride) * 0.06 * bobAmp);
    }
    if (raidenLocoRig.skirtSR) {
      raidenLocoRig.skirtSR.rotation.set(0, 0, 0.04 + Math.abs(stride) * 0.06 * bobAmp);
    }
    const backLift = Math.abs(stride) * 0.1 + 0.04 * bobAmp;
    const backRipple = Math.sin(bobPhase * 2.0) * 0.035 * bobAmp;
    for (let idx = 0; idx < raidenLocoRig.hemBL.length; idx++) {
      const k = idx === 0 ? 1.0 : 0.45;
      raidenLocoRig.hemBL[idx].rotation.set(
        (-backLift - backRipple) * k,
        turnSway * 0.22 * k,
        -turnSway * 0.18 * k,
      );
    }
    for (let idx = 0; idx < raidenLocoRig.hemBR.length; idx++) {
      const k = idx === 0 ? 1.0 : 0.45;
      raidenLocoRig.hemBR[idx].rotation.set(
        (-backLift + backRipple) * k,
        turnSway * 0.22 * k,
        -turnSway * 0.18 * k,
      );
    }
    if (raidenLocoRig.bowBack) {
      raidenLocoRig.bowBack.rotation.set(backRipple * 0.4, turnSway * 0.18, 0);
    }

    // Gravity-draped silk kimono sleeves & long Electro braid in character space (+Z = forward, +X = left, -Y = down)
    mitaBodyGroup.updateMatrixWorld(true);
    const sleeveSwayX = turnSway * 0.45;
    const sleeveLagZ = -0.26 - 0.1 * bobAmp;
    const aimGravityChain = (
      seg1: [THREE.Bone, THREE.Bone] | null,
      seg2: [THREE.Bone, THREE.Bone] | null,
      dx: number,
      dy: number,
      dz: number,
    ) => {
      if (seg1) {
        seg1[0].quaternion.identity();
        aimBoneDirBlended(seg1[0], seg1[1], dx, dy, dz, 1.0);
      }
      if (seg2) {
        seg2[0].quaternion.identity();
        aimBoneDirBlended(seg2[0], seg2[1], dx * 0.7, -0.96, dz * 0.85, 0.85);
      }
    };
    aimGravityChain(
      raidenLocoRig.sleeveR1,
      raidenLocoRig.sleeveR1Mid,
      -0.16 + sleeveSwayX,
      -0.93,
      sleeveLagZ - stride * 0.14 * bobAmp,
    );
    aimGravityChain(
      raidenLocoRig.sleeveR2,
      raidenLocoRig.sleeveR2Mid,
      -0.16 + sleeveSwayX,
      -0.93,
      sleeveLagZ - stride * 0.14 * bobAmp,
    );
    aimGravityChain(
      raidenLocoRig.sleeveL,
      raidenLocoRig.sleeveLMid,
      0.14 + sleeveSwayX,
      -0.94,
      sleeveLagZ + stride * 0.12 * bobAmp,
    );
  }

  const BRAID_TURN_MUL = [0.18, 0.34, 0.52, 0.72, 0.9];
  const BRAID_BASE_Y = [-0.94, -0.91, -0.78, -0.48, -0.22];
  const BRAID_BASE_Z = [-0.34, -0.41, -0.62, -0.87, -0.97];
  const BRAID_PHASE_OFF = [0, 0, 0, -0.6, -1.2];
  const BRAID_SWAY_AMP = [0, 0, 0.06, 0.09, 0.12];

  function updateRaidenBraidGravity(bobPhase: number, bobAmp: number, yawVel: number) {
    if (!raidenLocoRig || raidenLocoRig.braidChain.length === 0) return;
    const turnSway = Math.max(-0.2, Math.min(0.2, -yawVel * 0.04));
    const count = Math.min(raidenLocoRig.braidChain.length, 5);
    for (let i = 0; i < count; i++) {
      const [b, bChild] = raidenLocoRig.braidChain[i];
      const swayAmp = BRAID_SWAY_AMP[i];
      const tx =
        turnSway * BRAID_TURN_MUL[i] +
        (swayAmp > 0 ? Math.sin(bobPhase + BRAID_PHASE_OFF[i]) * swayAmp * bobAmp : 0);
      b.quaternion.identity();
      aimBoneDirBlended(b, bChild, tx, BRAID_BASE_Y[i], BRAID_BASE_Z[i], 1.0);
    }
  }

  const bodyLoader = createGltfLoader();
  let avatarLoadStarted = false;
  let avatarRenderReady = !onAvatarReady;

  function ensureAvatarLoaded() {
    if (avatarLoadStarted || disposed) return;
    avatarLoadStarted = true;
    bodyLoader.load(
      '/assets/raiden_shogun_smol.glb?v=7',
      (bgltf) => {
        if (disposed) return;
        const bRoot = bgltf.scene;

      // VRM 0.0 faces -Z; rotate Y by PI so she faces +Z in mitaBodyGroup space.
      // Keep adorable Smol proportions (~1.36m tall) and ground shoe soles (minY = 0.027) flush to floor.
      const smolScale = 1.12;
      bRoot.rotation.y = Math.PI;
      bRoot.scale.setScalar(smolScale);
      bRoot.position.y = -0.027 * smolScale;
      bRoot.updateMatrixWorld(true);

      // Hide attached VRChat hand prop meshes (dango skewer / lollipop) so she walks empty-handed
      bRoot.traverse((o) => {
        const nm = (o.name || '').toLowerCase();
        if (nm.includes('dango') || nm === 'body_2' || nm === 'loli') {
          o.visible = false;
        }
      });

      // Bind locomotion rig directly to the VRM humanoid + cloth/braid skeleton
      bindRaidenEmbeddedRig(bRoot);

      const loadedMeshes: THREE.SkinnedMesh[] = [];
      bRoot.traverse((o) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh && o.visible) {
          // Skip descendants of hidden props (e.g. dango skewer under Left wrist)
          let p: THREE.Object3D | null = o.parent;
          let hiddenAncestor = false;
          while (p) {
            if (!p.visible) {
              hiddenAncestor = true;
              break;
            }
            p = p.parent;
          }
          if (!hiddenAncestor) {
            loadedMeshes.push(o as THREE.SkinnedMesh);
          }
        }
      });

      blinkTargets.length = 0;

      // Share cel & outline material instances across primitives with identical texture/profile
      const celMatCache = new Map<string, THREE.MeshLambertMaterial>();
      const outlineMatCache = new Map<string, THREE.MeshBasicMaterial>();
      const getSharedOutlineMat = (thickness: number): THREE.MeshBasicMaterial => {
        const key = thickness.toFixed(4);
        let om = outlineMatCache.get(key);
        if (!om) {
          om = new THREE.MeshBasicMaterial({
            color: new THREE.Color(0x261436),
            side: THREE.BackSide,
          });
          om.customProgramCacheKey = () => `raiden_outline_${key}`;
          om.onBeforeCompile = (shader) => {
            shader.vertexShader = shader.vertexShader.replace(
              '#include <begin_vertex>',
              `#include <begin_vertex>
              #ifdef USE_SKINNING
                transformed += normalize(objectNormal) * ${key};
              #else
                transformed += normalize(normal) * ${key};
              #endif`,
            );
          };
          outlineMatCache.set(key, om);
        }
        return om;
      };

      loadedMeshes.forEach((obj) => {
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.frustumCulled = false;

        const origMats = Array.isArray(obj.material) ? obj.material : [obj.material];
        const firstMatName = ((origMats[0] as THREE.Material | undefined)?.name || '').toLowerCase();

        // Compute exact primitive Y bounds (compacted per-primitive geometry)
        if (!obj.geometry.boundingBox) {
          obj.geometry.computeBoundingBox();
        }
        const bb = obj.geometry.boundingBox;
        const minY = bb ? bb.min.y : 0;
        const maxY = bb ? bb.max.y : 0;

        const isTransparentOverlay = firstMatName === 'transparent';
        const isFaceMesh = firstMatName === 'azuki_head' || isTransparentOverlay;
        const isSkinBody = firstMatName === 'azuki_body';
        const isHairMat = firstMatName === 'hair_diffuse';
        const isHeadPart =
          isFaceMesh ||
          (isHairMat && maxY > 0.99) ||
          (firstMatName === 'body_diffuse' && minY > 0.96);

        obj.layers.set(isHeadPart ? 1 : 0);

        // Register VRM Eyes_Blink morph target for natural periodic eye blinking
        const blinkIdx =
          obj.morphTargetDictionary?.['Eyes_Blink'] ??
          (obj.morphTargetInfluences && obj.morphTargetInfluences.length > 0 && isFaceMesh ? 0 : -1);
        if (blinkIdx >= 0 && obj.morphTargetInfluences) {
          blinkTargets.push({ mesh: obj, index: blinkIdx });
        }

        const profile: 'face' | 'hair' | 'gold' | 'kimono' =
          isFaceMesh || isSkinBody ? 'face' : isHairMat ? 'hair' : 'kimono';

        const animeMats = origMats.map((mat) => {
          if (!mat) return mat;
          const std = mat as THREE.MeshStandardMaterial;
          if (std.map) {
            std.map.colorSpace = THREE.SRGBColorSpace;
            std.map.anisotropy = Math.min(maxAniso, 16);
          }
          const cacheKey = `${std.map?.uuid ?? 'none'}|${profile}|${isTransparentOverlay ? 't' : 'o'}`;
          let celMat = celMatCache.get(cacheKey);
          if (!celMat) {
            celMat = createRaidenAnimeCelMaterial(std.map || null, profile);
            if (isTransparentOverlay) {
              // Soft translucent blush & upper-eyelid shading overlay over azuki_head
              celMat.transparent = true;
              celMat.depthWrite = false;
              celMat.alphaTest = 0.01;
              celMat.polygonOffset = true;
              celMat.polygonOffsetFactor = -1;
              celMat.polygonOffsetUnits = -1;
            }
            celMatCache.set(cacheKey, celMat);
          }
          return celMat;
        });
        obj.material = Array.isArray(obj.material) ? animeMats : animeMats[0];

        // Skip BackSide outline on translucent blush/eyelid overlay so alpha quads never turn black
        if (isTransparentOverlay) {
          obj.castShadow = false;
          return;
        }

        // True 3D BackSide Inverted-Hull Anime Ink Outline (#261436) bound to the exact VRM skeleton
        const hullThickness = isFaceMesh ? 0.0012 : 0.0017;
        const outlineMat = getSharedOutlineMat(hullThickness);

        const sOutline = new THREE.SkinnedMesh(obj.geometry, outlineMat);
        sOutline.bind(obj.skeleton, obj.bindMatrix);
        if (obj.morphTargetInfluences) {
          sOutline.morphTargetInfluences = obj.morphTargetInfluences;
          sOutline.morphTargetDictionary = obj.morphTargetDictionary;
        }
        sOutline.name = `${obj.name}_outline`;
        sOutline.frustumCulled = false;
        sOutline.castShadow = false;
        sOutline.receiveShadow = false;
        sOutline.layers.mask = obj.layers.mask;
        sOutline.position.copy(obj.position);
        sOutline.quaternion.copy(obj.quaternion);
        sOutline.scale.copy(obj.scale);
        if (obj.parent) obj.parent.add(sOutline);
      });

        // Initialize head look rig in character-local space before attaching to mitaBodyGroup
        initHeadAndSkirtRigs(bRoot);
        mitaRoot = bRoot;
        mitaBodyGroup.add(bRoot);
        if (onAvatarReady) {
          onAvatarReady(mitaBodyGroup, () => {
            avatarRenderReady = true;
          });
        } else {
          avatarRenderReady = true;
        }
      },
      undefined,
      (err) => {
        avatarLoadStarted = false;
        console.error('Raiden Shogun Smol VRM load error:', err);
      },
    );
  }

  function switchMitaAnim(nextKey: MitaAnimKey, fadeSec?: number) {
    if (!mitaMixer || nextKey === mitaCurAnim) return;
    const prevAct = mitaActions[mitaCurAnim];
    const nextAct = mitaActions[nextKey] || mitaActions.walk || mitaActions.idle;
    if (!nextAct) return;
    nextAct.reset().setEffectiveWeight(1.0).play();
    if (prevAct && prevAct !== nextAct) {
      prevAct.crossFadeTo(nextAct, fadeSec || 0.16, false);
    }
    mitaCurAnim = nextKey;
  }

  let freeLookEnabled = false;
  let freeLookLastX: number | null = null;
  let freeLookLastY: number | null = null;
  let wasPointerLocked = false;

  function syncFreeLookCursor() {
    if (!exploreActive) {
      domElement.style.cursor = 'default';
    } else if (exploreDragging) {
      domElement.style.cursor = 'grabbing';
    } else if (freeLookEnabled) {
      domElement.style.cursor = 'crosshair';
    } else {
      domElement.style.cursor = 'grab';
    }
  }

  let lastEmittedPointerLockActive = false;
  function emitPointerLockActive(nextActive: boolean) {
    if (nextActive === lastEmittedPointerLockActive) return;
    lastEmittedPointerLockActive = nextActive;
    onPointerLockChange(nextActive);
  }

  function setFreeLook(next: boolean) {
    const enable = Boolean(next) && exploreActive && getPhoneProgress() <= 0.05;
    freeLookEnabled = enable;
    freeLookLastX = null;
    freeLookLastY = null;

    if (enable) {
      if (document.pointerLockElement !== domElement && domElement.requestPointerLock) {
        try {
          const maybePromise = domElement.requestPointerLock() as unknown as Promise<void> | undefined;
          if (maybePromise && typeof maybePromise.catch === 'function') {
            maybePromise.catch(() => {
              // Fallback to unlocked cursor free-look seamlessly when pointer lock is unavailable
            });
          }
        } catch {
          // Fallback to unlocked cursor free-look seamlessly when pointer lock is unavailable
        }
      }
    } else if (document.pointerLockElement === domElement && document.exitPointerLock) {
      try {
        document.exitPointerLock();
      } catch {
        // Ignore
      }
    }

    syncFreeLookCursor();
    const locked = exploreActive && document.pointerLockElement === domElement;
    emitPointerLockActive(exploreActive && (locked || freeLookEnabled));
  }

  function updatePointerLock() {
    const locked = exploreActive && document.pointerLockElement === domElement;
    if (locked) {
      pointerLockAt = performance.now();
      freeLookEnabled = true;
    } else if (wasPointerLocked) {
      freeLookEnabled = false;
      freeLookLastX = null;
      freeLookLastY = null;
    }
    wasPointerLocked = locked;
    syncFreeLookCursor();
    emitPointerLockActive(exploreActive && (locked || freeLookEnabled));
  }

  function onKeyDown(e: KeyboardEvent) {
    if (!exploreActive) return;
    const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase() || '';
    if (tag === 'input' || tag === 'textarea') return;
    if (e.code === 'KeyQ') {
      if (!e.repeat) {
        e.preventDefault();
        setFreeLook(!freeLookEnabled);
      }
      return;
    }
    if (e.code === 'Escape' && freeLookEnabled) {
      setFreeLook(false);
      return;
    }
    exploreKeys[e.code] = true;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
  }

  function onKeyUp(e: KeyboardEvent) {
    exploreKeys[e.code] = false;
  }

  function onWindowBlur() {
    for (const k in exploreKeys) {
      exploreKeys[k] = false;
    }
    exploreDragging = false;
    if (freeLookEnabled) {
      setFreeLook(false);
    }
  }

  function onCanvasPointerDown(e: PointerEvent) {
    if (!exploreActive || e.button !== 0 || getPhoneProgress() > 0.05) return;
    if (exploreDragging && exploreDragPointerId !== null && exploreDragPointerId !== e.pointerId) {
      return;
    }
    exploreDragging = true;
    exploreDragPointerId = e.pointerId;
    exploreLastX = e.clientX;
    exploreLastY = e.clientY;
    domElement.style.cursor = 'grabbing';
  }

  function onCanvasDblClick() {
    if (!exploreActive || getPhoneProgress() > 0.05) return;
    setFreeLook(true);
  }

  function onWindowPointerMove(e: PointerEvent) {
    if (!exploreActive) return;
    if (getPhoneProgress() > 0.05) {
      exploreDragging = false;
      exploreDragPointerId = null;
      if (freeLookEnabled) setFreeLook(false);
      return;
    }
    if (document.pointerLockElement === domElement) {
      if (performance.now() - pointerLockAt < 140) return;
      const mx = e.movementX || 0;
      const my = e.movementY || 0;
      if (Math.abs(mx) > 90 || Math.abs(my) > 90) return;
      exploreTargetYaw -= mx * 0.0022;
      exploreTargetPitch = Math.max(-1.25, Math.min(1.25, exploreTargetPitch - my * 0.002));
    } else if (freeLookEnabled && !exploreDragging) {
      if (freeLookLastX === null || freeLookLastY === null) {
        freeLookLastX = e.clientX;
        freeLookLastY = e.clientY;
        return;
      }
      const dx = e.clientX - freeLookLastX;
      const dy = e.clientY - freeLookLastY;
      freeLookLastX = e.clientX;
      freeLookLastY = e.clientY;
      if (Math.abs(dx) > 140 || Math.abs(dy) > 140) return;
      exploreTargetYaw -= dx * 0.0042;
      exploreTargetPitch = Math.max(-1.25, Math.min(1.25, exploreTargetPitch - dy * 0.0038));
    } else if (
      exploreDragging &&
      (exploreDragPointerId === null || e.pointerId === exploreDragPointerId)
    ) {
      const dx = e.clientX - exploreLastX;
      const dy = e.clientY - exploreLastY;
      exploreLastX = e.clientX;
      exploreLastY = e.clientY;
      if (Math.abs(dx) > 120 || Math.abs(dy) > 120) return;
      exploreTargetYaw -= dx * 0.0042;
      exploreTargetPitch = Math.max(-1.25, Math.min(1.25, exploreTargetPitch - dy * 0.0038));
    }
  }

  function onWindowPointerUp(e: PointerEvent) {
    if (!exploreActive) return;
    if (exploreDragPointerId !== null && e.pointerId !== exploreDragPointerId) return;
    exploreDragging = false;
    exploreDragPointerId = null;
    syncFreeLookCursor();
  }

  document.addEventListener('pointerlockchange', updatePointerLock);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);
  domElement.addEventListener('pointerdown', onCanvasPointerDown);
  domElement.addEventListener('dblclick', onCanvasDblClick);
  window.addEventListener('pointermove', onWindowPointerMove);
  window.addEventListener('pointerup', onWindowPointerUp);
  window.addEventListener('pointercancel', onWindowPointerUp);

  return {
    isActive() {
      return exploreActive;
    },
    preload() {
      ensureAvatarLoaded();
    },
    setVirtualMove(right: number, forward: number) {
      virtualMoveRight = Math.max(-1, Math.min(1, Number.isFinite(right) ? right : 0));
      virtualMoveFwd = Math.max(-1, Math.min(1, Number.isFinite(forward) ? forward : 0));
    },
    toggleFreeLook() {
      setFreeLook(!freeLookEnabled);
    },
    setActive(enable, skipReturnFly, onExitSyncCamera) {
      const next = !!enable;
      if (next === exploreActive) return;
      exploreActive = next;
      if (exploreActive) {
        ensureAvatarLoaded();
        const curPos = camera.position.clone();
        const fromQuat = camera.quaternion.clone();
        // Extract horizontal yaw safely from the view forward direction (never flips near nadir like Euler YXZ in bookOpen)
        _lookDir.set(0, 0, -1).applyQuaternion(fromQuat);
        const horizLen = Math.hypot(_lookDir.x, _lookDir.z);
        const startYaw = horizLen > 0.08 ? Math.atan2(-_lookDir.x, -_lookDir.z) : spawnYaw;
        const startPitch = Math.asin(Math.max(-1, Math.min(1, _lookDir.y)));
        const targetPitch = Math.max(-0.28, Math.min(0.18, startPitch));
        const toQuat = new THREE.Quaternion().setFromEuler(
          new THREE.Euler(targetPitch, startYaw, 0, 'YXZ'),
        );
        const standXZ = pushOutOfObstacles(curPos.x, curPos.z);

        explorePos.set(standXZ.x, EYE_HEIGHT, standXZ.z);
        exploreYaw = startYaw;
        explorePitch = targetPitch;
        exploreTargetYaw = startYaw;
        exploreTargetPitch = targetPitch;
        mitaBodyYaw = startYaw;
        prevExploreYaw = startYaw;
        smoothYawVel = 0.0;
        smoothHeadPitch = targetPitch;
        smoothHeadYaw = 0.0;
        smoothHeadRoll = 0.0;
        walkBobAmp = 0.0;
        mitaDiagYawOff = 0.0;
        exploreDragging = false;
        exploreDragPointerId = null;
        virtualMoveRight = 0;
        virtualMoveFwd = 0;

        if (skipReturnFly) {
          exploreEnterFly = null;
          camera.position.copy(explorePos);
          camera.quaternion.copy(toQuat);
        } else {
          exploreEnterFly = {
            fromPos: curPos,
            toPos: explorePos.clone(),
            fromQuat,
            toQuat,
            toYaw: startYaw,
            t: 0.0,
            dur: 0.72,
            skipFirstStep: true,
          };
        }
        domElement.style.cursor = 'grab';
      } else {
        exploreEnterFly = null;
        for (const k in exploreKeys) {
          exploreKeys[k] = false;
        }
        exploreDragging = false;
        exploreDragPointerId = null;
        freeLookEnabled = false;
        freeLookLastX = null;
        freeLookLastY = null;
        wasPointerLocked = false;
        virtualMoveRight = 0;
        virtualMoveFwd = 0;
        if (document.pointerLockElement === domElement && document.exitPointerLock) {
          try {
            document.exitPointerLock();
          } catch {
            // Ignore
          }
        }
        updatePointerLock();
        domElement.style.cursor = 'default';
        mitaBodyGroup.visible = false;

        _lookDir.set(0, 0, -1).applyQuaternion(camera.quaternion);
        _vP.copy(camera.position).addScaledVector(_lookDir, 0.9);
        onExitSyncCamera(camera.position, _vP, skipReturnFly);
      }
    },
    update(dt: number, flyDt = dt) {
      if (!exploreActive) {
        if (mitaBodyGroup.visible) mitaBodyGroup.visible = false;
        return;
      }
      if (freeLookEnabled && getPhoneProgress() > 0.05) {
        setFreeLook(false);
      }
      const step = Math.min(dt || 0.016, 0.035);
      const flyStep = Math.min(flyDt || dt || 0.016, 0.25);

      if (exploreEnterFly) {
        if (exploreEnterFly.skipFirstStep) {
          exploreEnterFly.skipFirstStep = false;
        } else {
          exploreEnterFly.t += flyStep / exploreEnterFly.dur;
        }
        const k = Math.min(1.0, exploreEnterFly.t);
        const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        camera.position.lerpVectors(exploreEnterFly.fromPos, exploreEnterFly.toPos, e);
        camera.quaternion.slerpQuaternions(exploreEnterFly.fromQuat, exploreEnterFly.toQuat, e);

        const bodyVisible = k > 0.45 && mitaRoot !== null && avatarRenderReady;
        mitaBodyGroup.visible = bodyVisible;
        if (bodyVisible) {
          const sinY = Math.sin(exploreEnterFly.toYaw);
          const cosY = Math.cos(exploreEnterFly.toYaw);
          mitaBodyGroup.position.set(
            explorePos.x + sinY * BODY_BACK_OFFSET,
            bedroomFloorY,
            explorePos.z + cosY * BODY_BACK_OFFSET,
          );
          mitaBodyGroup.rotation.y = exploreEnterFly.toYaw + Math.PI;
          if (headRig?.chest && headRig.hasSavedChestQ) {
            headRig.chest.quaternion.copy(headRig.savedChestQ);
          }
          updateRaidenLocomotion(step, 0, 0, 1, 0, 0);
          updateHeadRig(step, explorePitch, 0, 0, 0, 0);
          updateRaidenBraidGravity(0, 0, 0);
          updateSkirtRig(step, 0, 0, 0, 0, 0);
          updateBlink(step);
        }
        if (k >= 1.0) exploreEnterFly = null;
        return;
      }

      const lookDamp = 1.0 - Math.exp(-step * 16.0);
      prevExploreYaw = exploreYaw;
      exploreYaw += (exploreTargetYaw - exploreYaw) * lookDamp;
      explorePitch += (exploreTargetPitch - explorePitch) * lookDamp;
      const instYawVel = (exploreYaw - prevExploreYaw) / Math.max(step, 0.001);
      smoothYawVel += (instYawVel - smoothYawVel) * (1.0 - Math.exp(-step * 10.0));

      let fwdIn = virtualMoveFwd;
      let rightIn = virtualMoveRight;
      if (exploreKeys['KeyW'] || exploreKeys['ArrowUp']) fwdIn += 1;
      if (exploreKeys['KeyS'] || exploreKeys['ArrowDown']) fwdIn -= 1;
      if (exploreKeys['KeyD'] || exploreKeys['ArrowRight']) rightIn += 1;
      if (exploreKeys['KeyA'] || exploreKeys['ArrowLeft']) rightIn -= 1;

      const rawLen = Math.hypot(fwdIn, rightIn);
      const moving = rawLen > 0.05;
      const sprinting = !!(exploreKeys['ShiftLeft'] || exploreKeys['ShiftRight']);
      let normFwd = 0;
      let normRight = 0;
      if (moving) {
        const analogScale = Math.min(1.0, rawLen);
        normFwd = fwdIn / rawLen;
        normRight = rightIn / rawLen;
        const speed = (sprinting ? 2.0 : 1.25) * analogScale;
        const sinY = Math.sin(exploreYaw);
        const cosY = Math.cos(exploreYaw);
        const dx = (-sinY * normFwd + cosY * normRight) * speed * step;
        const dz = (-cosY * normFwd - sinY * normRight) * speed * step;
        const resolved = resolveWalkPos(
          explorePos.x + dx,
          explorePos.z + dz,
          explorePos.x,
          explorePos.z,
        );
        explorePos.x = resolved.x;
        explorePos.z = resolved.z;
        walkBobPhase += step * (sprinting ? 11.2 : 8.2) * (0.45 + 0.55 * analogScale);
      }
      const targetBob = moving ? Math.min(1.0, rawLen) : 0.0;
      walkBobAmp += (targetBob - walkBobAmp) * (1.0 - Math.exp(-step * 9.0));

      const bobY = Math.sin(walkBobPhase) * 0.015 * walkBobAmp;
      const bobX = Math.cos(walkBobPhase * 0.5) * 0.005 * walkBobAmp;
      const cosY = Math.cos(exploreYaw);
      const sinY = Math.sin(exploreYaw);
      camera.position.set(
        explorePos.x + cosY * bobX,
        EYE_HEIGHT + bobY,
        explorePos.z - sinY * bobX,
      );
      _exploreEuler.set(explorePitch, exploreYaw, 0, 'YXZ');
      camera.quaternion.setFromEuler(_exploreEuler);

      mitaBodyGroup.visible = mitaRoot !== null && avatarRenderReady;
      let targetDiagYaw = 0.0;
      const dirSign = fwdIn < 0 ? -1.0 : 1.0;
      if (!moving) {
        switchMitaAnim('idle', 0.22);
        if (mitaActions.idle) mitaActions.idle.timeScale = 1.0;
      } else {
        switchMitaAnim('walk', 0.16);
        if (mitaActions.walk) {
          mitaActions.walk.timeScale = dirSign * (sprinting ? 1.48 : 1.06);
        }
        if (fwdIn === 0 && rightIn !== 0) {
          targetDiagYaw = -rightIn * 0.9;
        } else {
          targetDiagYaw = -rightIn * dirSign * 0.45;
        }
      }
      mitaDiagYawOff += (targetDiagYaw - mitaDiagYawOff) * (1.0 - Math.exp(-step * 10.0));

      mitaBodyGroup.position.set(
        explorePos.x + sinY * BODY_BACK_OFFSET,
        bedroomFloorY,
        explorePos.z + cosY * BODY_BACK_OFFSET,
      );

      // Head leads gaze immediately while torso/hips follow smoothly behind (especially visible in mirrors)
      const yawDiff = exploreYaw - mitaBodyYaw;
      if (moving) {
        mitaBodyYaw += yawDiff * (1.0 - Math.exp(-step * 9.5));
      } else {
        const idleHeadZone = 0.42;
        if (Math.abs(yawDiff) > idleHeadZone) {
          const targetBody = exploreYaw - Math.sign(yawDiff) * idleHeadZone;
          mitaBodyYaw += (targetBody - mitaBodyYaw) * (1.0 - Math.exp(-step * 11.0));
        } else {
          mitaBodyYaw += yawDiff * (1.0 - Math.exp(-step * 1.15));
        }
      }
      const headRelYaw = Math.max(-0.62, Math.min(0.62, exploreYaw - mitaBodyYaw));

      mitaBodyGroup.rotation.y = mitaBodyYaw + Math.PI + mitaDiagYawOff;
      if (headRig?.chest && headRig.hasSavedChestQ) {
        headRig.chest.quaternion.copy(headRig.savedChestQ);
      }
      updateRaidenLocomotion(
        step,
        walkBobPhase,
        walkBobAmp,
        dirSign,
        smoothYawVel,
        normRight,
      );

      // Head tracks camera up/down pitch, turns independently within torso follow zone, and counter-rotates strafe
      const turnLeadYaw = Math.max(
        -0.25,
        Math.min(0.25, (exploreTargetYaw - exploreYaw) * 1.4 + smoothYawVel * 0.045),
      );
      const targetHeadYaw = headRelYaw - mitaDiagYawOff + turnLeadYaw;
      const targetHeadRoll = (headRelYaw * 0.12 + turnLeadYaw * 0.14) - normRight * 0.045;

      // mitaBodyGroup.updateMatrixWorld(true) already ran inside updateRaidenLocomotion,
      // and updateHeadRig / updateRaidenBraidGravity update their bone chains via updateBoneMatrixFast
      updateHeadRig(step, explorePitch, targetHeadYaw, targetHeadRoll, walkBobPhase, walkBobAmp);
      updateRaidenBraidGravity(walkBobPhase, walkBobAmp, smoothYawVel);
      updateSkirtRig(step, normFwd, normRight, smoothYawVel, walkBobPhase, walkBobAmp);
      updateBlink(step);
    },
    onBeforeMirrorRender() {
      if (!exploreActive || !mitaBodyGroup.visible || !phoneArmRig) return;
      const p = getPhoneProgress();
      if (p <= 0.005) {
        mirrorPhoneGroup.visible = false;
        phoneArmRig.isPosedForMirror = false;
        return;
      }
      const e = 1.0 - Math.pow(1.0 - Math.min(1.0, p), 3.0);

      // Save Raiden's normal walk/idle right arm, wrist, finger & right sleeve pose before mirror phone pose
      if (phoneArmRig.rightShoulder) {
        phoneArmRig.savedShoulderQ.copy(phoneArmRig.rightShoulder.quaternion);
      }
      phoneArmRig.savedArmQ.copy(phoneArmRig.rightArm.quaternion);
      phoneArmRig.savedElbowQ.copy(phoneArmRig.rightElbow.quaternion);
      phoneArmRig.savedWristQ.copy(phoneArmRig.rightWrist.quaternion);
      for (let i = 0; i < phoneArmRig.fingers.length; i++) {
        phoneArmRig.fingers[i].savedQ.copy(phoneArmRig.fingers[i].bone.quaternion);
      }
      for (let i = 0; i < phoneArmRig.sleeveBones.length; i++) {
        phoneArmRig.savedSleeveQs[i].copy(phoneArmRig.sleeveBones[i].quaternion);
      }
      phoneArmRig.isPosedForMirror = true;

      // 1. Lift right shoulder slightly and unwind walk arm roll cleanly from T-pose rest
      if (phoneArmRig.rightShoulder) {
        phoneArmRig.rightShoulder.quaternion.slerp(phoneArmRig.shoulderTargetQ, e);
        updateBoneMatrixFast(phoneArmRig.rightShoulder);
      }
      phoneArmRig.rightArm.quaternion.slerp(_qIdentity, e);
      phoneArmRig.rightElbow.quaternion.slerp(_qIdentity, e);

      // 2. Aim Raiden's real right upper arm & forearm to hold the smartphone in front of her face/upper chest
      aimBoneDirBlended(phoneArmRig.rightArm, phoneArmRig.rightElbow, -0.16, -0.58, 0.80, e);
      aimBoneDirBlended(phoneArmRig.rightElbow, phoneArmRig.rightWrist, 0.24, 0.86, 0.45, e);

      // 3. Orient Right wrist via a natural straight-wrist orthonormal basis in character space so:
      //    +X (fingers) tilt naturally up-left (~38 deg), -Y (palm normal) faces Raiden's eyes, +Y (phone back) faces mirror
      const bodyQ = mitaBodyGroup.quaternion;
      _vWristX.set(0.76, 0.60, 0.24).normalize().applyQuaternion(bodyQ);
      _vWristY.set(-0.22, -0.10, 0.97).normalize().applyQuaternion(bodyQ);
      _vWristZ.crossVectors(_vWristX, _vWristY).normalize();
      _vWristY.crossVectors(_vWristZ, _vWristX).normalize();
      _mWristBasis.makeBasis(_vWristX, _vWristY, _vWristZ);
      _qWristTargetW.setFromRotationMatrix(_mWristBasis);
      phoneArmRig.rightElbow.getWorldQuaternion(_qArmParent);
      _qArmTargetLocal.copy(_qArmParent).invert().multiply(_qWristTargetW);
      phoneArmRig.rightWrist.quaternion.slerp(_qArmTargetLocal, e);
      updateBoneMatrixFast(phoneArmRig.rightWrist);

      // 4. Curl Raiden's real 15 right-hand finger bones around the smartphone
      for (let i = 0; i < phoneArmRig.fingers.length; i++) {
        const f = phoneArmRig.fingers[i];
        f.bone.quaternion.slerp(f.gripQ, e);
      }

      // 5. Re-drape Raiden's right kimono sleeves downward under gravity from the raised elbow
      if (raidenLocoRig) {
        if (raidenLocoRig.sleeveR1) {
          raidenLocoRig.sleeveR1[0].quaternion.identity();
          aimBoneDirBlended(raidenLocoRig.sleeveR1[0], raidenLocoRig.sleeveR1[1], -0.14, -0.95, -0.26, 1.0);
        }
        if (raidenLocoRig.sleeveR1Mid) {
          raidenLocoRig.sleeveR1Mid[0].quaternion.identity();
          aimBoneDirBlended(raidenLocoRig.sleeveR1Mid[0], raidenLocoRig.sleeveR1Mid[1], -0.10, -0.97, -0.20, 0.85);
        }
        if (raidenLocoRig.sleeveR2) {
          raidenLocoRig.sleeveR2[0].quaternion.identity();
          aimBoneDirBlended(raidenLocoRig.sleeveR2[0], raidenLocoRig.sleeveR2[1], -0.14, -0.95, -0.26, 1.0);
        }
        if (raidenLocoRig.sleeveR2Mid) {
          raidenLocoRig.sleeveR2Mid[0].quaternion.identity();
          aimBoneDirBlended(raidenLocoRig.sleeveR2Mid[0], raidenLocoRig.sleeveR2Mid[1], -0.10, -0.97, -0.20, 0.85);
        }
      }

      mirrorPhoneGroup.visible = e > 0.12;
      if (mitaRoot) mitaRoot.updateMatrixWorld(true);
    },
    onAfterMirrorRender() {
      if (!phoneArmRig || !phoneArmRig.isPosedForMirror) return;
      mirrorPhoneGroup.visible = false;
      if (phoneArmRig.rightShoulder) {
        phoneArmRig.rightShoulder.quaternion.copy(phoneArmRig.savedShoulderQ);
      }
      phoneArmRig.rightArm.quaternion.copy(phoneArmRig.savedArmQ);
      phoneArmRig.rightElbow.quaternion.copy(phoneArmRig.savedElbowQ);
      phoneArmRig.rightWrist.quaternion.copy(phoneArmRig.savedWristQ);
      for (let i = 0; i < phoneArmRig.fingers.length; i++) {
        phoneArmRig.fingers[i].bone.quaternion.copy(phoneArmRig.fingers[i].savedQ);
      }
      for (let i = 0; i < phoneArmRig.sleeveBones.length; i++) {
        phoneArmRig.sleeveBones[i].quaternion.copy(phoneArmRig.savedSleeveQs[i]);
      }
      phoneArmRig.isPosedForMirror = false;
      if (mitaRoot) mitaRoot.updateMatrixWorld(true);
    },
    dispose() {
      disposed = true;
      document.removeEventListener('pointerlockchange', updatePointerLock);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      domElement.removeEventListener('pointerdown', onCanvasPointerDown);
      domElement.removeEventListener('dblclick', onCanvasDblClick);
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerUp);
      phoneBodyGeo.dispose();
      phoneBodyMat.dispose();
      phoneOutlineGeo.dispose();
      phoneOutlineMat.dispose();
      camIslandGeo.dispose();
      camIslandMat.dispose();
      camLensGeo.dispose();
      camLensMat.dispose();
      camRingGeo.dispose();
      camRingMat.dispose();
      phoneFrontGeo.dispose();
      phoneFrontMat.dispose();
      scene.remove(mitaBodyGroup);
    },
  };
}
