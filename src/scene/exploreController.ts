import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { linearHex } from './colorUtils';

export interface ExploreController {
  isActive: () => boolean;
  setActive: (
    enable: boolean,
    skipReturnFly: boolean,
    onExitSyncCamera: (pos: THREE.Vector3, target: THREE.Vector3, skipReturnFly: boolean) => void,
  ) => void;
  update: (dt: number) => void;
  onBeforeMirrorRender: () => void;
  onAfterMirrorRender: () => void;
  dispose: () => void;
}

interface ExploreControllerOptions {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  domElement: HTMLCanvasElement;
  roomOrigin: THREE.Vector3;
  floorY: number;
  layoutObstacles: ObstacleBox[];
  spawnX: number;
  spawnZ: number;
  spawnYaw: number;
  maxAniso: number;
  getPhoneProgress: () => number;
  onPointerLockChange: (isLocked: boolean) => void;
}

interface ObstacleBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface ExploreEnterFly {
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  fromYaw: number;
  toYaw: number;
  fromPitch: number;
  toPitch: number;
  t: number;
  dur: number;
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
    onPointerLockChange,
  } = opts;

  const bedroomFloorY = floorY;
  const bedroomCenterX = roomOrigin.x;
  const bedroomCenterZ = roomOrigin.z;

  const walkBounds = {
    minX: bedroomCenterX - 2.1,
    maxX: bedroomCenterX + 2.34,
    minZ: bedroomCenterZ - 2.12,
    maxZ: bedroomCenterZ + 2.12,
  };

  const obstacles: ObstacleBox[] = layoutObstacles.map((b) => ({
    minX: bedroomCenterX + b.minX,
    maxX: bedroomCenterX + b.maxX,
    minZ: bedroomCenterZ + b.minZ,
    maxZ: bedroomCenterZ + b.maxZ,
  }));

  function pushOutOfObstacles(px: number, pz: number) {
    let x = Math.max(walkBounds.minX, Math.min(walkBounds.maxX, px));
    let z = Math.max(walkBounds.minZ, Math.min(walkBounds.maxZ, pz));
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < obstacles.length; i++) {
        const b = obstacles[i];
        if (x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ) {
          const cands = [
            { x: b.minX - 0.06, z },
            { x: b.maxX + 0.06, z },
            { x, z: b.minZ - 0.06 },
            { x, z: b.maxZ + 0.06 },
          ].filter(
            (c) =>
              c.x >= walkBounds.minX &&
              c.x <= walkBounds.maxX &&
              c.z >= walkBounds.minZ &&
              c.z <= walkBounds.maxZ,
          );
          if (cands.length > 0) {
            cands.sort(
              (a, c) => Math.hypot(a.x - x, a.z - z) - Math.hypot(c.x - x, c.z - z),
            );
            x = cands[0].x;
            z = cands[0].z;
          }
        }
      }
    }
    return { x, z };
  }

  function resolveWalkPos(nx: number, nz: number, ox: number, oz: number) {
    let x = Math.max(walkBounds.minX, Math.min(walkBounds.maxX, nx));
    let z = Math.max(walkBounds.minZ, Math.min(walkBounds.maxZ, nz));
    for (let i = 0; i < obstacles.length; i++) {
      const b = obstacles[i];
      if (x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ) {
        const tryX = Math.max(walkBounds.minX, Math.min(walkBounds.maxX, ox));
        const tryZ = Math.max(walkBounds.minZ, Math.min(walkBounds.maxZ, oz));
        if (!(tryX > b.minX && tryX < b.maxX && z > b.minZ && z < b.maxZ)) {
          x = tryX;
        } else if (!(x > b.minX && x < b.maxX && tryZ > b.minZ && tryZ < b.maxZ)) {
          z = tryZ;
        } else {
          x = tryX;
          z = tryZ;
        }
      }
    }
    return { x, z };
  }

  const EYE_HEIGHT = bedroomFloorY + 1.31; // Grounded at Mita's neck/collarbone level
  const BODY_BACK_OFFSET = 0.132;
  let exploreActive = false;
  let exploreDragging = false;
  let exploreLastX = 0;
  let exploreLastY = 0;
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

  // Procedural Right-Arm Mirror Phone-Holding Rig (so Mita's real right arm + sculpted gripping hand holds her phone in mirrors)
  interface PhoneArmRig {
    rightArm: THREE.Bone;
    rightElbow: THREE.Bone;
    rightWrist: THREE.Bone;
    rightHandScaleBones: THREE.Bone[];
    armIdleQ: THREE.Quaternion;
    elbowIdleQ: THREE.Quaternion;
    savedArmQ: THREE.Quaternion;
    savedElbowQ: THREE.Quaternion;
    isPosedForMirror: boolean;
  }
  let phoneArmRig: PhoneArmRig | null = null;

  // Sculpted hand gripping phone (Body_Hand + MitaPhoneBody from mita_hand_phone.glb) on Layer 1 (mirror-only layer)
  const mirrorPhoneGroup = new THREE.Group();
  mirrorPhoneGroup.visible = false;
  mirrorPhoneGroup.layers.set(1);
  mitaBodyGroup.add(mirrorPhoneGroup);

  const mirrorHandPhoneLoader = new GLTFLoader();
  mirrorHandPhoneLoader.load(
    '/assets/mita_hand_phone.glb',
    (hpGltf) => {
      if (disposed) return;
      const hpRoot = hpGltf.scene;
      const keepMeshes: THREE.Mesh[] = [];
      const removeObjs: THREE.Object3D[] = [];
      hpRoot.traverse((o) => {
        if (!(o as THREE.Mesh).isMesh) return;
        const m = o as THREE.Mesh;
        // Keep only the sculpted gripping hand (Body_Hand) and smartphone (MitaPhoneBody);
        // discard Sweater001_Hand because Mita's connected Sweater001 sleeve connects at Right_wrist!
        if (m.name.toLowerCase().includes('sweater')) {
          removeObjs.push(m);
        } else {
          keepMeshes.push(m);
        }
      });
      removeObjs.forEach((m) => {
        m.visible = false;
        if (m.parent) m.parent.remove(m);
      });

      keepMeshes.forEach((obj) => {
        obj.castShadow = false;
        obj.receiveShadow = false;
        obj.frustumCulled = false;
        obj.layers.set(1);

        // Straighten & taper the angled FPS lower-wrist stub on Body_Hand so it seats vertically inside Mita's third-person sweater cuff
        if (obj.name.toLowerCase().includes('body') && obj.geometry?.attributes?.position) {
          const pos = obj.geometry.attributes.position as THREE.BufferAttribute;
          for (let i = 0; i < pos.count; i++) {
            let x = pos.getX(i);
            const y = pos.getY(i);
            let z = pos.getZ(i);
            // Eliminate the +X sideways FPS forearm flare below the thumb base (y < -0.012, x > -0.005)
            if (y < -0.012 && x > -0.005) {
              const t = Math.min(1.0, (-0.012 - y) / 0.042);
              const maxAllowedX = 0.044 - t * 0.022;
              if (x > maxAllowedX) {
                x = maxAllowedX + (x - maxAllowedX) * (1.0 - 0.88 * t);
              }
              z = z + (-0.022 - z) * (0.35 * t);
            }
            // Taper the bottom wrist cut rim (y < -0.048, where there are 0 finger vertices) into a neat vertical wrist plug
            if (y < -0.048) {
              const tRim = Math.min(1.0, (-0.048 - y) / 0.032);
              const cx = 0.014;
              const cz = -0.022;
              x = x + (cx - x) * (0.55 * tRim);
              z = z + (cz - z) * (0.55 * tRim);
            }
            pos.setXYZ(i, x, y, z);
          }
          pos.needsUpdate = true;
          obj.geometry.computeVertexNormals();
        }

        const origMats = Array.isArray(obj.material) ? obj.material : [obj.material];
        const animeMats = origMats.map((mat) => {
          if (!mat) return mat;
          const std = mat as THREE.MeshStandardMaterial;
          if (std.map) {
            std.map.colorSpace = THREE.SRGBColorSpace;
            std.map.anisotropy = Math.min(maxAniso, 8);
          }
          if (std.name === 'PhoneFrame' || std.name === 'PhoneScreenBg' || !std.map) {
            return new THREE.MeshBasicMaterial({
              color:
                std.name === 'PhoneScreenBg'
                  ? new THREE.Color(0x120b1a)
                  : new THREE.Color(0x1e1429),
              side: THREE.DoubleSide,
            });
          }
          return new THREE.MeshBasicMaterial({
            map: std.map || null,
            color: linearHex(0xf7efea),
            side: THREE.DoubleSide,
          });
        });
        obj.material = Array.isArray(obj.material) ? animeMats : animeMats[0];

        const outlineMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(0x3b1829),
          side: THREE.BackSide,
        });
        const hullThickness = 0.002;
        outlineMat.onBeforeCompile = (shader) => {
          shader.vertexShader = shader.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            transformed += normalize(normal) * ${hullThickness.toFixed(4)};`,
          );
        };
        const outlineMesh = new THREE.Mesh(obj.geometry, outlineMat);
        outlineMesh.name = `${obj.name}_mirror_outline`;
        outlineMesh.frustumCulled = false;
        outlineMesh.layers.set(1);
        outlineMesh.position.copy(obj.position);
        outlineMesh.quaternion.copy(obj.quaternion);
        outlineMesh.scale.copy(obj.scale);
        if (obj.parent) obj.parent.add(outlineMesh);
      });

      mirrorPhoneGroup.add(hpRoot);
    },
    undefined,
    () => {
      // Fallback only if asset fails
    },
  );

  const _vArmP0 = new THREE.Vector3();
  const _vArmP1 = new THREE.Vector3();
  const _vArmCurDir = new THREE.Vector3();
  const _vArmTargetDir = new THREE.Vector3();
  const _qArmWorldDelta = new THREE.Quaternion();
  const _qArmParent = new THREE.Quaternion();
  const _qArmTargetLocal = new THREE.Quaternion();

  function aimBoneDirBlended(
    bone: THREE.Bone,
    childBone: THREE.Bone,
    charDirX: number,
    charDirY: number,
    charDirZ: number,
    weight: number,
  ) {
    if (!bone.parent) return;
    bone.updateMatrixWorld(true);
    childBone.updateMatrixWorld(true);
    bone.getWorldPosition(_vArmP0);
    childBone.getWorldPosition(_vArmP1);
    _vArmCurDir.subVectors(_vArmP1, _vArmP0).normalize();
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
    bone.updateMatrixWorld(true);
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
    let rightArm: THREE.Bone | null = null;
    let rightElbow: THREE.Bone | null = null;
    let rightWrist: THREE.Bone | null = null;
    let rightItem: THREE.Bone | null = null;
    let twistForearm2R: THREE.Bone | null = null;
    const rightFingerRoots: THREE.Bone[] = [];

    bRoot.traverse((o) => {
      if (!(o as THREE.Bone).isBone) return;
      const bone = o as THREE.Bone;
      // GLTFLoader sanitizes spaces to underscores (e.g. "Left leg" -> "Left_leg"), so normalize
      const bn = bone.name.toLowerCase().replace(/[\s_.]+/g, '');
      if (bn === 'chest') chest = bone;
      else if (bn === 'neck2') neck2 = bone;
      else if (bn === 'neck1') neck1 = bone;
      else if (bn === 'head') headBone = bone;
      else if (bn === 'hips') hips = bone;
      else if (bn === 'leftleg') leftLeg = bone;
      else if (bn === 'leftknee') leftKnee = bone;
      else if (bn === 'rightleg') rightLeg = bone;
      else if (bn === 'rightarm') rightArm = bone;
      else if (bn === 'rightelbow') rightElbow = bone;
      else if (bn === 'rightwrist') rightWrist = bone;
      else if (bn === 'rightitem') rightItem = bone;
      else if (bn === 'twistforearm2r') twistForearm2R = bone;
      else if (
        bn === 'thumb0r' ||
        bn === 'indexfinger1r' ||
        bn === 'middlefinger1r' ||
        bn === 'ringfinger1r' ||
        bn === 'littlefinger1r'
      ) {
        rightFingerRoots.push(bone);
      }
    });

    if (rightArm && rightElbow && rightWrist) {
      const rightHandScaleBones: THREE.Bone[] = [...rightFingerRoots];

      // Isolate Body's right palm & wrist skin weights (Right_wrist + TwistForearm2.R) onto Right_item (a child of Right_wrist)
      // so we can retract 100% of Mita's open right hand + wrist skin during mirror phone view without shrinking Sweater001's wrist cuff!
      if (rightItem) {
        const rWristBone = rightWrist as THREE.Bone;
        const rItemBone = rightItem as THREE.Bone;
        const rTwist2Bone = twistForearm2R as THREE.Bone | null;
        rItemBone.position.set(0, 0, 0);
        rItemBone.quaternion.set(0, 0, 0, 1);
        rItemBone.scale.set(1, 1, 1);
        rItemBone.updateMatrixWorld(true);

        bRoot.traverse((o) => {
          const sk = o as THREE.SkinnedMesh;
          if (!sk.isSkinnedMesh || !sk.skeleton) return;
          const wristIdx = sk.skeleton.bones.indexOf(rWristBone);
          const itemIdx = sk.skeleton.bones.indexOf(rItemBone);
          const twist2Idx = rTwist2Bone ? sk.skeleton.bones.indexOf(rTwist2Bone) : -1;
          if (wristIdx < 0 || itemIdx < 0) return;
          sk.skeleton.boneInverses[itemIdx].copy(sk.skeleton.boneInverses[wristIdx]);

          // Remap Right_wrist and TwistForearm2.R -> Right_item on Body skin mesh (Body_outline shares the exact same geometry)
          if (sk.name === 'Body' || sk.name.startsWith('Body.')) {
            const siAttr = sk.geometry.attributes.skinIndex as THREE.BufferAttribute | undefined;
            if (siAttr) {
              for (let i = 0; i < siAttr.count; i++) {
                const ix = siAttr.getX(i);
                const iy = siAttr.getY(i);
                const iz = siAttr.getZ(i);
                const iw = siAttr.getW(i);
                if (ix === wristIdx || (twist2Idx >= 0 && ix === twist2Idx)) siAttr.setX(i, itemIdx);
                if (iy === wristIdx || (twist2Idx >= 0 && iy === twist2Idx)) siAttr.setY(i, itemIdx);
                if (iz === wristIdx || (twist2Idx >= 0 && iz === twist2Idx)) siAttr.setZ(i, itemIdx);
                if (iw === wristIdx || (twist2Idx >= 0 && iw === twist2Idx)) siAttr.setW(i, itemIdx);
              }
              siAttr.needsUpdate = true;
            }
          }
        });
        rightHandScaleBones.push(rItemBone);
      }

      phoneArmRig = {
        rightArm,
        rightElbow,
        rightWrist,
        rightHandScaleBones,
        armIdleQ: new THREE.Quaternion(-0.536, 0.015, -0.0005, 0.844).normalize(),
        elbowIdleQ: new THREE.Quaternion(0.0875, -0.152, 0.0585, 0.983).normalize(),
        savedArmQ: new THREE.Quaternion(),
        savedElbowQ: new THREE.Quaternion(),
        isPosedForMirror: false,
      };
    }

    if (headBone || neck1 || neck2) {
      const ch = chest as THREE.Bone | null;
      const n2 = neck2 as THREE.Bone | null;
      const n1 = neck1 as THREE.Bone | null;
      const hb = headBone as THREE.Bone | null;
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

  function applyWorldAxisBoneRotation(
    bone: THREE.Object3D,
    worldAxis: THREE.Vector3,
    angle: number,
  ) {
    if (Math.abs(angle) < 1e-5 || !bone.parent) return;
    bone.parent.updateMatrixWorld(true);
    bone.parent.getWorldQuaternion(_qParent);
    _vAxis.copy(worldAxis).applyQuaternion(_qParent.invert()).normalize();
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

    const joints: Array<[THREE.Bone | null, number, number, number]> = [
      [headRig.chest, 0.11, 0.16, 0.15],
      [headRig.neck2, 0.22, 0.24, 0.22],
      [headRig.neck1, 0.24, 0.24, 0.23],
      [headRig.head, 0.43, 0.36, 0.40],
    ];

    for (let i = 0; i < joints.length; i++) {
      const [bone, pw, yw, rw] = joints[i];
      if (!bone) continue;
      applyWorldAxisBoneRotation(bone, yawAxisW, totalYaw * yw);
      applyWorldAxisBoneRotation(bone, pitchAxisW, -totalPitch * pw);
      applyWorldAxisBoneRotation(bone, rollAxisW, totalRoll * rw);
      bone.updateMatrixWorld(true);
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
    chain.bones[0].updateMatrixWorld(true);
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

    // Ensure hips & legs have up-to-date world transforms from the AnimationMixer
    mitaBodyGroup.updateMatrixWorld(true);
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
    const turnFlutter = Math.min(0.045, Math.abs(yawVel) * 0.018);
    const speedMag = Math.min(1.0, Math.hypot(moveFwd, moveRight));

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

      applySkirtChainFlare(
        chain,
        chain.currentFlare,
        Math.max(0, walkRipple + turnFlutter * 0.2 * sideScale),
      );
    }
  }

  // Procedural 3D eyelid/eyelash blink controller (animates Head.002 + shared outline geometry)
  interface BlinkVert {
    idx: number;
    dx: number;
    dy: number;
  }
  let blinkGeo: THREE.BufferGeometry | null = null;
  let blinkBasePos: Float32Array | null = null;
  let blinkVerts: BlinkVert[] = [];
  let blinkLastApplied = -1;
  let blinkState: 'open' | 'closing' | 'hold' | 'opening' = 'open';
  let blinkTimer = 1.6; // First natural blink shortly after entering explore
  let blinkPhaseT = 0;
  let blinkDoublePending = false;

  function initHeadBlinkRig(headMesh: THREE.Mesh) {
    const geo = headMesh.geometry;
    const posAttr = geo.attributes.position as THREE.BufferAttribute | undefined;
    const uvAttr = geo.attributes.uv as THREE.BufferAttribute | undefined;
    if (!posAttr || !uvAttr) return;

    const count = posAttr.count;
    const basePos = new Float32Array(posAttr.array.length);
    basePos.set(posAttr.array as Float32Array);

    const verts: BlinkVert[] = [];
    const yClosed = 1.5795;

    for (let i = 0; i < count; i++) {
      const y = basePos[i * 3 + 1];
      const u = uvAttr.getX(i);
      const v = uvAttr.getY(i);

      // 1. Upper Eyelashes (bot-right UV island, y <= 1.622 separates lashes cleanly from brows)
      if (u > 0.52 && v > 0.84 && y <= 1.622) {
        const closedY = yClosed + (y - yClosed) * 0.12;
        verts.push({
          idx: i,
          dx: -0.0018,
          dy: closedY - y,
        });
        continue;
      }

      // 2. Eyebrows (bot-right UV island, y > 1.622): subtle expressive dip on blink
      if (u > 0.52 && v > 0.84 && y > 1.622) {
        verts.push({
          idx: i,
          dx: 0,
          dy: -0.0014,
        });
        continue;
      }

      // 3. Upper Eyelid Skin (left & right eye socket regions on Face.001)
      const inLeftEye = u > 0.295 && u < 0.445 && v > 0.31 && v < 0.435;
      const inRightEye = u > 0.555 && u < 0.705 && v > 0.31 && v < 0.435;
      if ((inLeftEye || inRightEye) && y > 1.581 && y < 1.630) {
        const uCenter = inLeftEye ? 0.37 : 0.63;
        const uNorm = Math.min(1.0, Math.abs(u - uCenter) / 0.072);
        const horizWeight = Math.cos(uNorm * Math.PI * 0.5);
        // Taper smoothly toward upper brow ridge (1.630) and lower lid (1.581)
        const topFade = y > 1.616 ? Math.max(0, 1.0 - (y - 1.616) / 0.014) : 1.0;
        const botFade = Math.min(1.0, (y - 1.581) / 0.008);
        const w = horizWeight * topFade * botFade;
        if (w > 0.01) {
          verts.push({
            idx: i,
            dx: -0.0022 * w,
            dy: (yClosed - y) * w,
          });
        }
        continue;
      }

      // 4. Iris & Sclera: gently tuck inward (+X) during blink to guarantee zero poke-through
      const isIris = u < 0.17 && v < 0.18 && y < 1.63;
      const isSclera = u > 0.84 && v > 0.50 && v < 0.68;
      if (isIris || isSclera) {
        verts.push({
          idx: i,
          dx: 0.0048,
          dy: (1.592 - y) * 0.18,
        });
      }
    }

    blinkGeo = geo;
    blinkBasePos = basePos;
    blinkVerts = verts;
    blinkLastApplied = -1;
  }

  function applyBlinkAmount(amount: number) {
    if (!blinkGeo || !blinkBasePos || blinkVerts.length === 0) return;
    if (Math.abs(amount - blinkLastApplied) < 0.001) return;
    blinkLastApplied = amount;

    const posAttr = blinkGeo.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    for (let i = 0; i < blinkVerts.length; i++) {
      const bv = blinkVerts[i];
      const o = bv.idx * 3;
      arr[o] = blinkBasePos[o] + bv.dx * amount;
      arr[o + 1] = blinkBasePos[o + 1] + bv.dy * amount;
    }
    posAttr.needsUpdate = true;
  }

  function updateBlink(step: number) {
    if (!blinkGeo) return;
    let amt = 0;
    if (blinkState === 'open') {
      blinkTimer -= step;
      if (blinkTimer <= 0) {
        blinkState = 'closing';
        blinkPhaseT = 0;
      }
    } else if (blinkState === 'closing') {
      blinkPhaseT += step / 0.068;
      if (blinkPhaseT >= 1.0) {
        amt = 1.0;
        blinkState = 'hold';
        blinkPhaseT = 0;
      } else {
        // Fast organic close
        amt = blinkPhaseT * blinkPhaseT * (3.0 - 2.0 * blinkPhaseT);
      }
    } else if (blinkState === 'hold') {
      amt = 1.0;
      blinkPhaseT += step / 0.036;
      if (blinkPhaseT >= 1.0) {
        blinkState = 'opening';
        blinkPhaseT = 0;
      }
    } else if (blinkState === 'opening') {
      blinkPhaseT += step / 0.115;
      if (blinkPhaseT >= 1.0) {
        amt = 0.0;
        blinkState = 'open';
        if (blinkDoublePending) {
          blinkDoublePending = false;
          blinkTimer = 0.14;
        } else {
          blinkDoublePending = Math.random() < 0.22;
          blinkTimer = 2.4 + Math.random() * 3.1;
        }
      } else {
        const k = 1.0 - blinkPhaseT;
        amt = k * k * (3.0 - 2.0 * k);
      }
    }
    applyBlinkAmount(amt);
  }

  const bodyLoader = new GLTFLoader();
  bodyLoader.load(
    '/assets/mita_rigged_pov.glb',
    (bgltf) => {
      if (disposed) return;
      const bRoot = bgltf.scene;
      const bodyMeshes: THREE.Mesh[] = [];
      bRoot.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) bodyMeshes.push(o as THREE.Mesh);
      });

      bodyMeshes.forEach((obj) => {
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.frustumCulled = false;

        const nLow = `${obj.name || ''} ${obj.parent?.name || ''}`.toLowerCase();
        const isHeadPart =
          nLow.includes('head') ||
          nLow.includes('hair') ||
          nLow.includes('attribute') ||
          nLow.includes('tail');
        if (isHeadPart) {
          obj.layers.set(1);
        } else {
          obj.layers.set(0);
        }

        const origMats = Array.isArray(obj.material) ? obj.material : [obj.material];
        const isFaceMesh = nLow.includes('head') || nLow.includes('face');
        if (isFaceMesh) {
          initHeadBlinkRig(obj);
        }

        const animeMats = origMats.map((mat) => {
          if (!mat) return mat;
          const std = mat as THREE.MeshStandardMaterial;
          if (std.map) {
            std.map.colorSpace = THREE.SRGBColorSpace;
            std.map.anisotropy = Math.min(maxAniso, 8);
          }
          return new THREE.MeshBasicMaterial({
            map: std.map || null,
            color: linearHex(0xf7efea),
            side: THREE.DoubleSide,
          });
        });
        obj.material = Array.isArray(obj.material) ? animeMats : animeMats[0];

        // True 3D BackSide Inverted-Hull Anime Ink Outline (#3b1829)
        const outlineMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(0x3b1829),
          side: THREE.BackSide,
        });
        const hullThickness = isFaceMesh ? 0.0015 : 0.0023;
        outlineMat.onBeforeCompile = (shader) => {
          shader.vertexShader = shader.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            #ifdef USE_SKINNING
              transformed += normalize(objectNormal) * ${hullThickness.toFixed(4)};
            #else
              transformed += normalize(normal) * ${hullThickness.toFixed(4)};
            #endif`,
          );
        };

        let outlineMesh: THREE.Mesh;
        if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
          const skinned = obj as THREE.SkinnedMesh;
          const sOutline = new THREE.SkinnedMesh(skinned.geometry, outlineMat);
          sOutline.bind(skinned.skeleton, skinned.bindMatrix);
          outlineMesh = sOutline;
        } else {
          outlineMesh = new THREE.Mesh(obj.geometry, outlineMat);
        }
        outlineMesh.name = `${obj.name}_outline`;
        outlineMesh.frustumCulled = false;
        outlineMesh.castShadow = false;
        outlineMesh.receiveShadow = false;
        outlineMesh.layers.mask = obj.layers.mask;
        outlineMesh.position.copy(obj.position);
        outlineMesh.quaternion.copy(obj.quaternion);
        outlineMesh.scale.copy(obj.scale);
        if (obj.parent) obj.parent.add(outlineMesh);
      });

      // Initialize rigs in pure character-local space before attaching to mitaBodyGroup
      initHeadAndSkirtRigs(bRoot);
      mitaRoot = bRoot;
      mitaBodyGroup.add(bRoot);

      if (bgltf.animations && bgltf.animations.length > 0) {
        mitaMixer = new THREE.AnimationMixer(bRoot);
        for (let i = 0; i < bgltf.animations.length; i++) {
          const clip = bgltf.animations[i];
          // Strip broken half-authored skirt tracks and Right_item tracks so our solvers have clean authority
          clip.tracks = clip.tracks.filter((tr) => {
            const tn = tr.name.toLowerCase();
            return !tn.includes('skirt') && !tn.includes('right_item') && !tn.includes('rightitem');
          });
          // Shift Blender Frame-1 start offset (t0 = 0.0333s) to t = 0.0s so loop wrap has zero dead-frame pause
          let minTime = Infinity;
          for (let t = 0; t < clip.tracks.length; t++) {
            const times = clip.tracks[t].times;
            if (times.length > 0 && times[0] < minTime) minTime = times[0];
          }
          if (minTime > 0 && isFinite(minTime)) {
            for (let t = 0; t < clip.tracks.length; t++) {
              const times = clip.tracks[t].times;
              for (let k = 0; k < times.length; k++) {
                times[k] = Math.max(0, times[k] - minTime);
              }
            }
          }
          clip.resetDuration();

          const cn = (clip.name || '').toLowerCase();
          if (cn.includes('idle')) mitaActions.idle = mitaMixer.clipAction(clip);
          else if (cn.includes('strafel')) mitaActions.strafeL = mitaMixer.clipAction(clip);
          else if (cn.includes('strafer')) mitaActions.strafeR = mitaMixer.clipAction(clip);
          else if (cn.includes('walk')) mitaActions.walk = mitaMixer.clipAction(clip);
        }
        if (!mitaActions.idle) mitaActions.idle = mitaMixer.clipAction(bgltf.animations[0]);
        if (mitaActions.idle) mitaActions.idle.play();
      }
    },
    undefined,
    (err) => {
      console.error('Mita rigged body GLB load error:', err);
    },
  );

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

  function updatePointerLock() {
    const locked = exploreActive && document.pointerLockElement === domElement;
    if (locked) pointerLockAt = performance.now();
    onPointerLockChange(locked);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (!exploreActive) return;
    const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase() || '';
    if (tag === 'input' || tag === 'textarea') return;
    exploreKeys[e.code] = true;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
  }

  function onKeyUp(e: KeyboardEvent) {
    exploreKeys[e.code] = false;
  }

  function onWindowBlur() {
    Object.keys(exploreKeys).forEach((k) => {
      exploreKeys[k] = false;
    });
    exploreDragging = false;
  }

  function onCanvasPointerDown(e: PointerEvent) {
    if (!exploreActive || e.button !== 0) return;
    exploreDragging = true;
    exploreLastX = e.clientX;
    exploreLastY = e.clientY;
    domElement.style.cursor = 'grabbing';
  }

  function onCanvasDblClick() {
    if (!exploreActive) return;
    if (document.pointerLockElement !== domElement && domElement.requestPointerLock) {
      try {
        domElement.requestPointerLock();
      } catch {
        // Ignore pointer lock errors in restricted iframes
      }
    }
  }

  function onWindowPointerMove(e: PointerEvent) {
    if (!exploreActive) return;
    if (document.pointerLockElement === domElement) {
      if (performance.now() - pointerLockAt < 140) return;
      const mx = e.movementX || 0;
      const my = e.movementY || 0;
      if (Math.abs(mx) > 90 || Math.abs(my) > 90) return;
      exploreTargetYaw -= mx * 0.0022;
      exploreTargetPitch = Math.max(-1.25, Math.min(1.25, exploreTargetPitch - my * 0.002));
    } else if (exploreDragging) {
      const dx = e.clientX - exploreLastX;
      const dy = e.clientY - exploreLastY;
      exploreLastX = e.clientX;
      exploreLastY = e.clientY;
      if (Math.abs(dx) > 120 || Math.abs(dy) > 120) return;
      exploreTargetYaw -= dx * 0.0042;
      exploreTargetPitch = Math.max(-1.25, Math.min(1.25, exploreTargetPitch - dy * 0.0038));
    }
  }

  function onWindowPointerUp() {
    if (!exploreActive) return;
    exploreDragging = false;
    domElement.style.cursor = 'grab';
  }

  document.addEventListener('pointerlockchange', updatePointerLock);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);
  domElement.addEventListener('pointerdown', onCanvasPointerDown);
  domElement.addEventListener('dblclick', onCanvasDblClick);
  window.addEventListener('pointermove', onWindowPointerMove);
  window.addEventListener('pointerup', onWindowPointerUp);

  return {
    isActive() {
      return exploreActive;
    },
    setActive(enable, skipReturnFly, onExitSyncCamera) {
      const next = !!enable;
      if (next === exploreActive) return;
      exploreActive = next;
      if (exploreActive) {
        const curPos = camera.position.clone();
        const curEuler = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
        const startYaw = curEuler.y;
        const startPitch = curEuler.x;
        const targetPitch = Math.max(-0.32, Math.min(0.22, startPitch));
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

        exploreEnterFly = {
          fromPos: curPos,
          toPos: explorePos.clone(),
          fromYaw: startYaw,
          toYaw: startYaw,
          fromPitch: startPitch,
          toPitch: targetPitch,
          t: 0.0,
          dur: 0.72,
        };
        domElement.style.cursor = 'grab';
      } else {
        exploreEnterFly = null;
        Object.keys(exploreKeys).forEach((k) => {
          exploreKeys[k] = false;
        });
        exploreDragging = false;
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
        const syncedTarget = camera.position.clone().addScaledVector(_lookDir, 0.9);
        onExitSyncCamera(camera.position.clone(), syncedTarget, skipReturnFly);
      }
    },
    update(dt: number) {
      if (!exploreActive) {
        mitaBodyGroup.visible = false;
        return;
      }
      const step = Math.min(dt || 0.016, 0.05);

      if (exploreEnterFly) {
        exploreEnterFly.t += step / exploreEnterFly.dur;
        const k = Math.min(1.0, exploreEnterFly.t);
        const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        camera.position.lerpVectors(exploreEnterFly.fromPos, exploreEnterFly.toPos, e);
        const pNow =
          exploreEnterFly.fromPitch + (exploreEnterFly.toPitch - exploreEnterFly.fromPitch) * e;
        _exploreEuler.set(pNow, exploreEnterFly.toYaw, 0, 'YXZ');
        camera.quaternion.setFromEuler(_exploreEuler);

        mitaBodyGroup.visible = k > 0.45;
        if (mitaBodyGroup.visible) {
          const sinY = Math.sin(exploreEnterFly.toYaw);
          const cosY = Math.cos(exploreEnterFly.toYaw);
          mitaBodyGroup.position.set(
            explorePos.x + sinY * BODY_BACK_OFFSET,
            bedroomFloorY + 0.035,
            explorePos.z + cosY * BODY_BACK_OFFSET,
          );
          mitaBodyGroup.rotation.y = exploreEnterFly.toYaw + Math.PI;
        }
        if (headRig?.chest && headRig.hasSavedChestQ) {
          headRig.chest.quaternion.copy(headRig.savedChestQ);
        }
        if (mitaMixer) mitaMixer.update(step);
        if (mitaBodyGroup.visible) {
          mitaBodyGroup.updateMatrixWorld(true);
          updateHeadRig(step, pNow, 0, 0, 0, 0);
          updateSkirtRig(step, 0, 0, 0, 0, 0);
        }
        updateBlink(step);
        if (k >= 1.0) exploreEnterFly = null;
        return;
      }

      const lookDamp = 1.0 - Math.exp(-step * 16.0);
      prevExploreYaw = exploreYaw;
      exploreYaw += (exploreTargetYaw - exploreYaw) * lookDamp;
      explorePitch += (exploreTargetPitch - explorePitch) * lookDamp;
      const instYawVel = (exploreYaw - prevExploreYaw) / Math.max(step, 0.001);
      smoothYawVel += (instYawVel - smoothYawVel) * (1.0 - Math.exp(-step * 10.0));

      let fwdIn = 0;
      let rightIn = 0;
      if (exploreKeys['KeyW'] || exploreKeys['ArrowUp']) fwdIn += 1;
      if (exploreKeys['KeyS'] || exploreKeys['ArrowDown']) fwdIn -= 1;
      if (exploreKeys['KeyD'] || exploreKeys['ArrowRight']) rightIn += 1;
      if (exploreKeys['KeyA'] || exploreKeys['ArrowLeft']) rightIn -= 1;

      const moving = fwdIn !== 0 || rightIn !== 0;
      const sprinting = !!(exploreKeys['ShiftLeft'] || exploreKeys['ShiftRight']);
      let normFwd = 0;
      let normRight = 0;
      if (moving) {
        const len = Math.hypot(fwdIn, rightIn);
        normFwd = fwdIn / len;
        normRight = rightIn / len;
        const speed = sprinting ? 2.0 : 1.25;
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
        walkBobPhase += step * (sprinting ? 11.2 : 8.2);
      }
      const targetBob = moving ? 1.0 : 0.0;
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

      mitaBodyGroup.visible = true;
      let targetDiagYaw = 0.0;
      if (!moving) {
        switchMitaAnim('idle', 0.22);
        if (mitaActions.idle) mitaActions.idle.timeScale = 1.0;
      } else {
        switchMitaAnim('walk', 0.16);
        const dirSign = fwdIn < 0 ? -1.0 : 1.0;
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
        bedroomFloorY + 0.035,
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
      if (mitaMixer) mitaMixer.update(step);

      // Head tracks camera up/down pitch, turns independently within torso follow zone, and counter-rotates strafe
      const turnLeadYaw = Math.max(
        -0.25,
        Math.min(0.25, (exploreTargetYaw - exploreYaw) * 1.4 + smoothYawVel * 0.045),
      );
      const targetHeadYaw = headRelYaw - mitaDiagYawOff + turnLeadYaw;
      const targetHeadRoll = (headRelYaw * 0.12 + turnLeadYaw * 0.14) - normRight * 0.045;

      mitaBodyGroup.updateMatrixWorld(true);
      updateHeadRig(step, explorePitch, targetHeadYaw, targetHeadRoll, walkBobPhase, walkBobAmp);
      updateSkirtRig(step, normFwd, normRight, smoothYawVel, walkBobPhase, walkBobAmp);
      if (mitaRoot) mitaRoot.updateMatrixWorld(true);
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
      phoneArmRig.savedArmQ.copy(phoneArmRig.rightArm.quaternion);
      phoneArmRig.savedElbowQ.copy(phoneArmRig.rightElbow.quaternion);
      phoneArmRig.isPosedForMirror = true;

      // Blend from steady base arm roll so walk/idle forearm twist never shifts the cuff away from the hand
      phoneArmRig.rightArm.quaternion.slerp(phoneArmRig.armIdleQ, e);
      phoneArmRig.rightElbow.quaternion.slerp(phoneArmRig.elbowIdleQ, e);

      // Pose Mita's real right arm naturally holding up her smartphone in front of her right shoulder/chest
      aimBoneDirBlended(phoneArmRig.rightArm, phoneArmRig.rightElbow, -0.28, -0.9, 0.36, e);
      aimBoneDirBlended(phoneArmRig.rightElbow, phoneArmRig.rightWrist, 0.14, 0.74, 0.65, e);

      const showSculptedPhoneHand = e > 0.15;
      if (showSculptedPhoneHand) {
        for (let i = 0; i < phoneArmRig.rightHandScaleBones.length; i++) {
          phoneArmRig.rightHandScaleBones[i].scale.set(0.0001, 0.0001, 0.0001);
        }
      }
      if (mitaRoot) mitaRoot.updateMatrixWorld(true);

      // Position the Layer-1 sculpted gripping hand + smartphone seated inside Mita's right wrist cuff
      phoneArmRig.rightWrist.getWorldPosition(_vArmP0);
      mitaBodyGroup.worldToLocal(_vArmP0);
      mirrorPhoneGroup.rotation.set(-0.08, Math.PI + 0.12, -0.12);
      // Seat Body_Hand's straightened wrist cylinder [0.022, -0.044, -0.022] inside Right_wrist so the bottom edge is buried inside the red sweater cuff
      _vArmP1.set(0.022, -0.044, -0.022).applyQuaternion(mirrorPhoneGroup.quaternion);
      mirrorPhoneGroup.position.subVectors(_vArmP0, _vArmP1);
      mirrorPhoneGroup.updateMatrixWorld(true);
      mirrorPhoneGroup.visible = showSculptedPhoneHand;
    },
    onAfterMirrorRender() {
      if (!phoneArmRig || !phoneArmRig.isPosedForMirror) return;
      mirrorPhoneGroup.visible = false;
      phoneArmRig.rightArm.quaternion.copy(phoneArmRig.savedArmQ);
      phoneArmRig.rightElbow.quaternion.copy(phoneArmRig.savedElbowQ);
      for (let i = 0; i < phoneArmRig.rightHandScaleBones.length; i++) {
        phoneArmRig.rightHandScaleBones[i].scale.set(1, 1, 1);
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
      scene.remove(mitaBodyGroup);
    },
  };
}
