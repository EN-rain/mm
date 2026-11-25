import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BedroomSceneHandle, MeshNormalEntry, SceneCallbacks } from '../types/scene';
import { createPostProcessPipeline, type PostProcessPipeline } from './postProcess';
import { createHardcoverBookRig, type BookRigController } from './bookRig';
import { createMonitorOS, type MonitorOSController } from './monitorOS';
import { createPhoneRig, type PhoneRigController } from './phoneRig';
import { createExploreController, type ExploreController } from './exploreController';
import { createPlanarMirrors, type PlanarMirrorsController } from './planarMirrors';
import { applyRoomLayout } from './roomLayout';
import { linearHex } from './colorUtils';

type CameraMode = 'default' | 'bookOpen' | 'works' | 'explore';

interface CameraFlyState {
  fromPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toPos: THREE.Vector3;
  toTarget: THREE.Vector3;
  t: number;
  dur: number;
}

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export class BedroomSceneController implements BedroomSceneHandle {
  private container: HTMLDivElement;
  private callbacks: SceneCallbacks;
  private isSoftwareGl: boolean;
  private scene: THREE.Scene;
  private renderer: THREE.WebGLRenderer;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private postProcess: PostProcessPipeline;
  private dustMotes: THREE.Points;
  private moteGeo: THREE.BufferGeometry;
  private moteMat: THREE.ShaderMaterial;
  private meshEntries: MeshNormalEntry[] = [];

  private normalMatFront: THREE.MeshNormalMaterial;
  private normalMatDouble: THREE.MeshNormalMaterial;
  private roomRoot: THREE.Object3D | null = null;
  private doorGroup: THREE.Group | null = null;
  private windowSun: THREE.SpotLight;

  private bookRig: BookRigController | null = null;
  private monitorOS: MonitorOSController | null = null;
  private phoneRig: PhoneRigController | null = null;
  private exploreCtrl: ExploreController | null = null;
  private planarMirrors: PlanarMirrorsController | null = null;

  private defaultCamPos = new THREE.Vector3(1.62, 1.56, 1.78);
  private defaultCamTarget = new THREE.Vector3(-0.95, 1.15, -0.52);
  private bookOpenCamPos = new THREE.Vector3(0.985, 0.656, -0.011);
  private bookOpenCamTarget = new THREE.Vector3(0.985, 0.386, -0.027);

  private baseCamPos = new THREE.Vector3(1.62, 1.56, 1.78);
  private baseCamTarget = new THREE.Vector3(-0.95, 1.15, -0.52);
  private camMode: CameraMode = 'default';
  private camFly: CameraFlyState | null = null;

  private hoverMouse = { tx: 0, ty: 0, x: 0, y: 0 };
  private parAmp = { px: 0.016, py: 0.009, yaw: 0.01, pitch: 0.006 };
  private _right = new THREE.Vector3();
  private _up = new THREE.Vector3();
  private _qYaw = new THREE.Quaternion();
  private _qPitch = new THREE.Quaternion();

  private downX = 0;
  private downY = 0;
  private lastHoverCheck = 0;
  private frameId = 0;
  private timerId = 0;
  private lastFrameTime = performance.now();
  private isTabHidden = false;
  private disposed = false;

  constructor(container: HTMLDivElement, callbacks: SceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();

    // Scene & Renderer
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xf6d8e2);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    const dpr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // Windowsill sunlight & props are static: bake shadow map once instead of re-rendering 60x/sec
    this.renderer.shadowMap.autoUpdate = false;
    this.container.appendChild(this.renderer.domElement);

    // Camera & OrbitControls (locked to hover parallax / scripted views)
    this.camera = new THREE.PerspectiveCamera(
      53,
      window.innerWidth / window.innerHeight,
      0.04,
      45,
    );
    this.camera.layers.enable(2);
    this.scene.add(this.camera);
    this.camera.position.copy(this.defaultCamPos);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enabled = false;
    this.controls.enableRotate = false;
    this.controls.enableZoom = false;
    this.controls.enablePan = false;
    this.controls.target.copy(this.defaultCamTarget);

    // Post-processing pipeline
    const rtWidth = Math.max(1, Math.floor(window.innerWidth * dpr));
    const rtHeight = Math.max(1, Math.floor(window.innerHeight * dpr));
    this.postProcess = createPostProcessPipeline(this.renderer, this.camera, rtWidth, rtHeight);

    // Cozy, even rose-plum ambient lighting (matte room with zero washed-out walls or stray reflections)
    const hemiLight = new THREE.HemisphereLight(
      linearHex(0xffeef0),
      linearHex(0x9a677c),
      0.52 * Math.PI,
    );
    this.scene.add(hemiLight);

    const ambientLight = new THREE.AmbientLight(linearHex(0xe2b4c4), 0.22 * Math.PI);
    this.scene.add(ambientLight);

    // Localized sunlight strictly restricted to the windowsill recess (fan, flower pot, stool, book, juice box)
    const windowSun = new THREE.SpotLight(
      linearHex(0xfff1dc),
      3.8 * Math.PI,
      1.72,
      0.66,
      0.55,
      2,
    );
    windowSun.position.set(-3.26, 3.64, 0.22);
    windowSun.target.position.set(-2.54, 2.75, -0.05);
    windowSun.castShadow = !this.isSoftwareGl;
    windowSun.shadow.mapSize.set(1024, 1024);
    windowSun.shadow.camera.near = 0.25;
    windowSun.shadow.camera.far = 2.05;
    windowSun.shadow.bias = -0.00025;
    windowSun.shadow.normalBias = 0.008;
    windowSun.shadow.radius = 2.4;
    this.scene.add(windowSun);
    this.scene.add(windowSun.target);
    this.windowSun = windowSun;

    // Floating sunlit dust motes
    const motePos: number[] = [];
    const motePhase: number[] = [];
    for (let i = 0; i < 55; i++) {
      motePos.push(
        -2.0 + Math.random() * 3.6,
        0.6 + Math.random() * 2.1,
        -1.7 + Math.random() * 3.4,
      );
      motePhase.push(Math.random() * 6.28318);
    }
    this.moteGeo = new THREE.BufferGeometry();
    this.moteGeo.setAttribute('position', new THREE.Float32BufferAttribute(motePos, 3));
    this.moteGeo.setAttribute('aPhase', new THREE.Float32BufferAttribute(motePhase, 1));
    this.moteMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute float aPhase;
        uniform float uTime;
        varying float vPhase;
        void main() {
          vPhase = aPhase;
          vec3 p = position + vec3(sin(uTime * 0.35 + aPhase) * 0.05, cos(uTime * 0.28 + aPhase) * 0.05, 0.0);
          vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp(10.0 / -mvPosition.z, 1.8, 4.5);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying float vPhase;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          if (d > 0.5) discard;
          float glow = pow(1.0 - d * 2.0, 2.0);
          float tw = 0.5 + 0.5 * sin(uTime * 1.8 + vPhase);
          gl_FragColor = vec4(1.0, 0.96, 0.94, glow * tw * 0.38);
        }
      `,
    });
    this.dustMotes = new THREE.Points(this.moteGeo, this.moteMat);
    this.scene.add(this.dustMotes);

    this.normalMatFront = new THREE.MeshNormalMaterial({ side: THREE.FrontSide });
    this.normalMatDouble = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });

    this.bindEvents();
    this.loadRoom();
    this.scheduleNextFrame();
  }

  private bindEvents() {
    window.addEventListener('pointermove', this.onWindowPointerMove);
    window.addEventListener('pointerleave', this.onWindowPointerLeave);
    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.renderer.domElement.addEventListener('pointerdown', this.onCanvasPointerDown);
    this.renderer.domElement.addEventListener('pointerup', this.onCanvasPointerUp);
    this.renderer.domElement.addEventListener('pointermove', this.onCanvasPointerMove);
  }

  private onVisibilityChange = () => {
    this.isTabHidden = document.hidden;
    if (this.isTabHidden) {
      cancelAnimationFrame(this.frameId);
      window.clearTimeout(this.timerId);
    } else if (!this.disposed) {
      this.lastFrameTime = performance.now();
      this.scheduleNextFrame();
    }
  };

  private onWindowPointerMove = (e: PointerEvent) => {
    this.hoverMouse.tx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    this.hoverMouse.ty = -((e.clientY / Math.max(1, window.innerHeight)) * 2 - 1);
  };

  private onWindowPointerLeave = () => {
    this.hoverMouse.tx = 0;
    this.hoverMouse.ty = 0;
  };

  private onCanvasPointerDown = (e: PointerEvent) => {
    this.downX = e.clientX;
    this.downY = e.clientY;
  };

  private onCanvasPointerUp = (e: PointerEvent) => {
    const dist = Math.hypot(e.clientX - this.downX, e.clientY - this.downY);
    if (dist >= 6) return;

    // 1. Smartphone Contacts screen (always active when raised)
    if (this.phoneRig?.handlePointerUp(e.clientX, e.clientY)) {
      return;
    }

    // 2. Desktop Monitor OS (interactive even in Works or Explore)
    if (this.monitorOS?.handlePointerUp(e.clientX, e.clientY)) {
      return;
    }

    // 3. Hardcover Book (disabled while in Explore POV)
    if (!this.isExploreMode()) {
      this.bookRig?.handlePointerUp(e.clientX, e.clientY);
    }
  };

  private onCanvasPointerMove = (e: PointerEvent) => {
    if (e.buttons !== 0) return;
    if (this.isExploreMode()) return;

    const now = performance.now();
    if (now - this.lastHoverCheck < 20) return;
    this.lastHoverCheck = now;

    const hitPhone = this.phoneRig?.handlePointerMove(e.clientX, e.clientY) ?? false;
    if (hitPhone) {
      this.renderer.domElement.style.cursor = 'pointer';
      return;
    }

    const hitMonitor =
      this.camMode !== 'bookOpen'
        ? (this.monitorOS?.handlePointerMove(e.clientX, e.clientY) ?? false)
        : false;
    const hitBook =
      !hitMonitor && this.camMode !== 'works' && this.bookRig
        ? this.bookRig.hitTest(e.clientX, e.clientY) !== null
        : false;

    this.renderer.domElement.style.cursor = hitMonitor || hitBook ? 'pointer' : 'default';
  };

  private onResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const p = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(p);
    this.renderer.setSize(w, h);
    const rtWidth = Math.max(1, Math.floor(w * p));
    const rtHeight = Math.max(1, Math.floor(h * p));
    this.postProcess.resize(rtWidth, rtHeight);
    this.planarMirrors?.resize(rtWidth, rtHeight);
  };

  private startCameraFly(toPos: THREE.Vector3, toTarget: THREE.Vector3, durationSec = 1.15) {
    this.camFly = {
      fromPos: this.baseCamPos.clone(),
      fromTarget: this.baseCamTarget.clone(),
      toPos: toPos.clone(),
      toTarget: toTarget.clone(),
      t: 0,
      dur: durationSec,
    };
  }

  private loadRoom() {
    this.callbacks.onProgress(22, 'Loading bedroom scene...');
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy
      ? this.renderer.capabilities.getMaxAnisotropy()
      : 4;

    const gltfLoader = new GLTFLoader();
    gltfLoader.load(
      '/assets/mita_bedroom.glb',
      (gltf) => {
        if (this.disposed) return;
        this.callbacks.onProgress(62, 'Building lighting & interactive book...');

        const roomRoot = gltf.scene;
        this.roomRoot = roomRoot;
        let doorTexture: THREE.Texture | null = null;

        roomRoot.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            const isArray = Array.isArray(mesh.material);
            const rawMats = isArray
              ? (mesh.material as THREE.Material[])
              : [mesh.material as THREE.Material];
            const litMats: THREE.Material[] = [];
            const normalMats: THREE.Material[] = [];
            let isShellObj = false;
            let skipShadowCast = false;

            for (let i = 0; i < rawMats.length; i++) {
              const oldMat = rawMats[i] as THREE.MeshStandardMaterial | undefined;
              const isShell = !!(oldMat && oldMat.side === THREE.FrontSide);
              const mName = (oldMat && oldMat.name ? oldMat.name : '').toLowerCase();
              if (isShell) isShellObj = true;
              if (
                mName === 'window' ||
                mName === 'window room' ||
                mName === 'picture 2' ||
                mName === 'hanging light' ||
                mName === 'socket' ||
                mName === 'switch' ||
                mName === 'plug' ||
                mName === 'mat_70' ||
                mName === 'mat_123' ||
                mName === 'mat_125' ||
                mName === 'mat_145' ||
                mName === 'mat_72' ||
                mName === 'mat_75' ||
                mName === 'mat_164'
              ) {
                skipShadowCast = true;
              }

              if (oldMat) {
                const isWallpaperMat = mName === 'mat_67';
                if (oldMat.map) {
                  if (isWallpaperMat) {
                    oldMat.map.dispose();
                  } else {
                    oldMat.map.anisotropy = Math.min(maxAniso, 8);
                    if (mName === 'door' && !doorTexture) {
                      doorTexture = oldMat.map;
                    }
                  }
                }

                // Convert to pure matte diffuse MeshLambertMaterial:
                // 1) Eliminates all PBR specular light reflections on chairs, trolley & walls
                // 2) Drops the invalid uv1 lightmap binding (GLB TEXCOORD_1 stores [-1,1] smooth normals)
                const lambert = new THREE.MeshLambertMaterial({
                  name: oldMat.name,
                  color: isWallpaperMat
                    ? new THREE.Color(0xfed4d6)
                    : oldMat.color
                      ? oldMat.color.clone()
                      : new THREE.Color(0xffffff),
                  map: isWallpaperMat ? null : (oldMat.map ?? null),
                  alphaMap: oldMat.alphaMap ?? null,
                  emissive: oldMat.emissive ? oldMat.emissive.clone() : new THREE.Color(0x000000),
                  emissiveMap: oldMat.emissiveMap ?? null,
                  emissiveIntensity: oldMat.emissiveIntensity ?? 1,
                  side: oldMat.side,
                  transparent: false,
                  alphaTest: oldMat.transparent ? 0.35 : oldMat.alphaTest,
                  depthWrite: true,
                  vertexColors: oldMat.vertexColors,
                });

                if (mName === 'window') {
                  lambert.emissive.copy(linearHex(0xfffaf6));
                  lambert.emissiveIntensity = 1.45;
                } else if (mName === 'mat_125') {
                  lambert.emissive.copy(linearHex(0xffbe55));
                  lambert.emissiveIntensity = 0.2;
                } else if (mName.includes('hanging light')) {
                  lambert.emissive.copy(linearHex(0xffdcd8));
                  lambert.emissiveIntensity = 0.22;
                }

                oldMat.dispose();
                litMats.push(lambert);
                normalMats.push(isShell ? this.normalMatFront : this.normalMatDouble);
              } else {
                litMats.push(rawMats[i]);
                normalMats.push(this.normalMatDouble);
              }
            }

            mesh.material = isArray ? litMats : litMats[0];
            mesh.castShadow = isShellObj ? false : !skipShadowCast;
            mesh.receiveShadow = true;

            this.meshEntries.push({
              mesh,
              isArray,
              litMats,
              normalMats,
            });
          }
        });

        const box = new THREE.Box3().setFromObject(roomRoot);
        const center = box.getCenter(new THREE.Vector3());
        roomRoot.position.set(-center.x, -box.min.y, -center.z);
        this.scene.add(roomRoot);
        roomRoot.updateMatrixWorld(true);

        // Rearrange bedroom furniture into the new open studio-loft layout
        const layout = applyRoomLayout(roomRoot);
        for (let i = 0; i < layout.addedWallMeshes.length; i++) {
          const pm = layout.addedWallMeshes[i];
          this.meshEntries.push({
            mesh: pm,
            isArray: false,
            litMats: [pm.material as THREE.Material],
            normalMats: [this.normalMatFront],
          });
        }

        // Compute exact world vertex bounds from visible room meshes (Box3.setFromObject inflates rotated meshes vertically by ~2m!)
        const exactBox = new THREE.Box3();
        const vertTmp = new THREE.Vector3();
        roomRoot.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (!m.isMesh || !m.visible || !m.geometry?.attributes?.position) return;
          const posAttr = m.geometry.attributes.position as THREE.BufferAttribute;
          for (let i = 0; i < posAttr.count; i++) {
            vertTmp.fromBufferAttribute(posAttr, i).applyMatrix4(m.matrixWorld);
            exactBox.expandByPoint(vertTmp);
          }
        });
        const exactFloorY = exactBox.min.y;

        // Place floating dust motes inside the actual room volume above the floor
        this.dustMotes.position.y = exactFloorY;

        // Compute exact windowsill bounds from mesh_170 vertices and aim the localized SpotLight strictly onto it
        const sillObj = roomRoot.getObjectByName('mesh_170') ?? roomRoot.getObjectByName('mesh_264');
        const sillBox = new THREE.Box3();
        if (sillObj) {
          sillObj.traverse((obj) => {
            const m = obj as THREE.Mesh;
            if (!m.isMesh || !m.geometry?.attributes?.position) return;
            const posAttr = m.geometry.attributes.position as THREE.BufferAttribute;
            for (let i = 0; i < posAttr.count; i++) {
              vertTmp.fromBufferAttribute(posAttr, i).applyMatrix4(m.matrixWorld);
              sillBox.expandByPoint(vertTmp);
            }
          });
        }
        if (!sillBox.isEmpty()) {
          const sillCenterZ = (sillBox.min.z + sillBox.max.z) * 0.5;
          const sillFloorY = sillBox.min.y + 0.03;
          // Position just outside the upper window glass, aimed down onto the sill props only
          this.windowSun.position.set(
            sillBox.min.x - 0.45,
            sillFloorY + 0.90,
            sillCenterZ + 0.22,
          );
          this.windowSun.target.position.set(
            (sillBox.min.x + sillBox.max.x) * 0.5 + 0.04,
            sillFloorY,
            sillCenterZ - 0.05,
          );
          this.windowSun.target.updateMatrixWorld();
          this.windowSun.shadow.camera.updateProjectionMatrix();
        }

        // Build the missing 3D wooden bedroom door inside the +X wall cutout using the GLB's embedded door texture
        if (doorTexture) {
          this.buildBedroomDoor(doorTexture);
        }

        // Hide static tabletop cards replaced by our live interactive book
        ['mesh_159', 'mesh_265', 'mesh_266', 'mesh_267'].forEach((cardName) => {
          const cardObj = roomRoot.getObjectByName(cardName);
          if (cardObj) cardObj.visible = false;
        });

        // Compute exact tabletop center & height from mesh_274
        const tableObj = roomRoot.getObjectByName('mesh_274') as THREE.Mesh | undefined;
        let tx = 1.05;
        let ty = 0.372;
        let tz = -0.027;
        if (tableObj?.geometry?.attributes?.position) {
          const posAttr = tableObj.geometry.attributes.position as THREE.BufferAttribute;
          const v = new THREE.Vector3();
          let minX = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          let minZ = Infinity;
          let maxZ = -Infinity;
          for (let i = 0; i < posAttr.count; i++) {
            v.fromBufferAttribute(posAttr, i).applyMatrix4(tableObj.matrixWorld);
            if (v.x < minX) minX = v.x;
            if (v.x > maxX) maxX = v.x;
            if (v.y > maxY) maxY = v.y;
            if (v.z < minZ) minZ = v.z;
            if (v.z > maxZ) maxZ = v.z;
          }
          let sumX = 0;
          let sumZ = 0;
          let topCount = 0;
          for (let i = 0; i < posAttr.count; i++) {
            v.fromBufferAttribute(posAttr, i).applyMatrix4(tableObj.matrixWorld);
            if (v.y >= maxY - 0.015) {
              sumX += v.x;
              sumZ += v.z;
              topCount++;
            }
          }
          tx = topCount > 0 ? sumX / topCount : (minX + maxX) * 0.5;
          ty = maxY;
          tz = topCount > 0 ? sumZ / topCount : (minZ + maxZ) * 0.5;
        }
        const tablePos = new THREE.Vector3(tx, ty, tz);

        // Configure camera focus targets around tabletop book
        this.defaultCamTarget.set(tx + 0.012, ty + 0.02, tz);
        this.defaultCamPos.set(tx + 0.012, ty + 0.48, tz + 0.5);
        this.bookOpenCamTarget.set(tx - 0.065, ty + 0.014, tz);
        this.bookOpenCamPos.set(tx - 0.065, ty + 0.284, tz + 0.016);

        this.baseCamPos.copy(this.defaultCamPos);
        this.baseCamTarget.copy(this.defaultCamTarget);
        this.camera.position.copy(this.defaultCamPos);
        this.controls.target.copy(this.defaultCamTarget);
        this.controls.update();

        // Build all interactive subsystems
        this.bookRig = createHardcoverBookRig({
          scene: this.scene,
          camera: this.camera,
          domElement: this.renderer.domElement,
          tablePos,
          maxAniso,
          normalMatFront: this.normalMatFront,
          meshEntries: this.meshEntries,
          onZoomOpen: () => {
            this.camMode = 'bookOpen';
            this.startCameraFly(this.bookOpenCamPos, this.bookOpenCamTarget, 0.95);
          },
          onZoomClosed: () => {
            this.camMode = 'default';
            this.startCameraFly(this.defaultCamPos, this.defaultCamTarget, 0.95);
          },
        });

        this.phoneRig = createPhoneRig({
          camera: this.camera,
          domElement: this.renderer.domElement,
          maxAniso,
          onDismiss: () => {
            this.callbacks.onPhoneOpenChange(false);
          },
        });

        this.monitorOS = createMonitorOS({
          roomRoot,
          camera: this.camera,
          domElement: this.renderer.domElement,
          maxAniso,
          monitorTransform: layout.monitorTransform,
        });

        this.exploreCtrl = createExploreController({
          scene: this.scene,
          camera: this.camera,
          domElement: this.renderer.domElement,
          roomOrigin: roomRoot.position,
          floorY: exactFloorY,
          layoutObstacles: layout.localObstacles,
          spawnX: layout.localSpawnX,
          spawnZ: layout.localSpawnZ,
          spawnYaw: layout.spawnYaw,
          maxAniso,
          getPhoneProgress: () => this.phoneRig?.getProgress() ?? 0,
          onPointerLockChange: this.callbacks.onPointerLockChange,
        });

        this.planarMirrors = createPlanarMirrors({
          roomRoot,
          renderer: this.renderer,
          rtWidth: this.postProcess.colorRT.width,
          rtHeight: this.postProcess.colorRT.height,
          isSoftwareGl: this.isSoftwareGl,
          tallMirrorTransform: layout.tallMirrorTransform,
          vanityMirrorTransform: layout.vanityMirrorTransform,
        });

        // Freeze static room/monitor/mirror world matrices so Three.js skips 110+ matrix recomposes every frame
        roomRoot.updateMatrixWorld(true);
        roomRoot.traverse((obj) => {
          obj.matrixAutoUpdate = false;
        });

        // Bake the static windowsill shadow map once and pre-compile GPU shaders during load
        if (!this.isSoftwareGl) {
          this.renderer.shadowMap.needsUpdate = true;
          this.renderer.compile(this.scene, this.camera);
        }

        this.callbacks.onProgress(100, 'Welcome home.');
        window.setTimeout(() => {
          if (!this.disposed) this.callbacks.onLoaded();
        }, 320);
      },
      (xhr) => {
        if (xhr.total > 0) {
          const pct = 20 + Math.round((xhr.loaded / xhr.total) * 40);
          this.callbacks.onProgress(pct, 'Loading bedroom scene...');
        }
      },
      (err) => {
        console.error('Bedroom GLTF load error:', err);
      },
    );
  }

  private buildBedroomDoor(doorTex: THREE.Texture) {
    const doorGroup = new THREE.Group();
    doorGroup.name = 'bedroom_door_assembly';

    const doorMat = new THREE.MeshLambertMaterial({
      name: 'door_panel_matte',
      map: doorTex,
      side: THREE.FrontSide,
    });

    type UvRect = { uMin: number; uMax: number; vMin: number; vMax: number };
    const panelRect: UvRect = { uMin: 0.004, uMax: 0.456, vMin: 0.004, vMax: 0.996 };
    const woodStripRect: UvRect = { uMin: 0.875, uMax: 0.985, vMin: 0.05, vMax: 0.92 };
    const metalRect: UvRect = { uMin: 0.68, uMax: 0.82, vMin: 0.04, vMax: 0.24 };

    const remapBoxUvs = (
      geo: THREE.BoxGeometry,
      defaultRect: UvRect,
      negXFaceRect?: UvRect,
    ) => {
      const uv = geo.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) {
        // In Three.js BoxGeometry, vertices 4..7 form the -X (room-facing) face
        const rect = negXFaceRect && i >= 4 && i < 8 ? negXFaceRect : defaultRect;
        const u = uv.getX(i);
        const v = uv.getY(i);
        // GLB textures have flipY=false, so v=0 is top and v=1 is bottom
        uv.setXY(
          i,
          rect.uMin + u * (rect.uMax - rect.uMin),
          rect.vMin + (1 - v) * (rect.vMax - rect.vMin),
        );
      }
      uv.needsUpdate = true;
    };

    const partGeos: THREE.BufferGeometry[] = [];
    const pushPart = (
      geo: THREE.BufferGeometry,
      x: number,
      y: number,
      z: number,
      rotZ = 0,
    ) => {
      if (rotZ !== 0) geo.rotateZ(rotZ);
      geo.translate(x, y, z);
      const normalized = geo.index ? geo.toNonIndexed() : geo;
      if (normalized !== geo) geo.dispose();
      partGeos.push(normalized);
    };

    // 1. Solid 2-panel wooden door leaf sitting flush behind the existing inner lever handle (X = 2.7385)
    const leafGeo = new THREE.BoxGeometry(0.048, 1.610, 0.768);
    remapBoxUvs(leafGeo, woodStripRect, panelRect);
    pushPart(leafGeo, 2.7625, 2.925, 1.7415);

    // 2. Recessed 3D wooden jambs lining the +X wall doorway opening (X = 2.654 -> 2.746)
    const sideJambGeoL = new THREE.BoxGeometry(0.094, 1.608, 0.024);
    remapBoxUvs(sideJambGeoL, woodStripRect);
    pushPart(sideJambGeoL, 2.699, 2.925, 1.372);

    const sideJambGeoR = new THREE.BoxGeometry(0.094, 1.608, 0.024);
    remapBoxUvs(sideJambGeoR, woodStripRect);
    pushPart(sideJambGeoR, 2.699, 2.925, 2.111);

    const topJambGeo = new THREE.BoxGeometry(0.094, 0.024, 0.764);
    remapBoxUvs(topJambGeo, woodStripRect);
    pushPart(topJambGeo, 2.699, 3.717, 1.7415);

    // Bottom wooden threshold plate sealing the recessed floor gap between wall edge and door leaf
    const thresholdGeo = new THREE.BoxGeometry(0.106, 0.014, 0.768);
    remapBoxUvs(thresholdGeo, woodStripRect);
    pushPart(thresholdGeo, 2.700, 2.126, 1.7415);

    // 3. Interior wooden casing trim framing the doorway on the +X bedroom wall (X = 2.647)
    const casingGeoL = new THREE.BoxGeometry(0.016, 1.650, 0.048);
    remapBoxUvs(casingGeoL, woodStripRect);
    pushPart(casingGeoL, 2.647, 2.948, 1.344);

    const casingGeoR = new THREE.BoxGeometry(0.016, 1.650, 0.048);
    remapBoxUvs(casingGeoR, woodStripRect);
    pushPart(casingGeoR, 2.647, 2.948, 2.139);

    const casingGeoTop = new THREE.BoxGeometry(0.016, 0.048, 0.844);
    remapBoxUvs(casingGeoTop, woodStripRect);
    pushPart(casingGeoTop, 2.647, 3.749, 1.7415);

    // 4. Brushed-metal escutcheon backplate & collar anchoring the existing door handle stem (mesh_172)
    const plateGeo = new THREE.BoxGeometry(0.008, 0.130, 0.036);
    remapBoxUvs(plateGeo, metalRect);
    pushPart(plateGeo, 2.735, 2.862, 2.0387);

    const collarGeo = new THREE.CylinderGeometry(0.014, 0.015, 0.010, 16);
    const collarUv = collarGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < collarUv.count; i++) {
      const u = collarUv.getX(i);
      const v = collarUv.getY(i);
      collarUv.setXY(
        i,
        metalRect.uMin + u * (metalRect.uMax - metalRect.uMin),
        metalRect.vMin + (1 - v) * (metalRect.vMax - metalRect.vMin),
      );
    }
    collarUv.needsUpdate = true;
    pushPart(collarGeo, 2.734, 2.883, 2.0387, Math.PI / 2);

    // Merge all 10 static door parts into a single draw call
    const mergedDoorGeo = mergeGeometries(partGeos, false);
    for (let i = 0; i < partGeos.length; i++) {
      partGeos[i].dispose();
    }
    if (mergedDoorGeo) {
      mergedDoorGeo.computeBoundingSphere();
      const doorMesh = new THREE.Mesh(mergedDoorGeo, doorMat);
      doorMesh.castShadow = false;
      doorMesh.receiveShadow = true;
      doorMesh.updateMatrixWorld(true);
      doorMesh.matrixAutoUpdate = false;
      doorGroup.add(doorMesh);
      this.meshEntries.push({
        mesh: doorMesh,
        isArray: false,
        litMats: [doorMat],
        normalMats: [this.normalMatFront],
      });
    } else {
      doorMat.dispose();
    }

    doorGroup.updateMatrixWorld(true);
    doorGroup.matrixAutoUpdate = false;
    this.scene.add(doorGroup);
    this.doorGroup = doorGroup;
  }

  private updateCameraFlyAndParallax(dt: number) {
    if (this.exploreCtrl?.isActive()) {
      this.exploreCtrl.update(dt);
      return;
    }
    this.exploreCtrl?.update(dt);

    const step = Math.min(dt || 0.016, 0.05);
    if (this.camFly) {
      this.camFly.t += step / this.camFly.dur;
      const k = Math.min(1.0, this.camFly.t);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      this.baseCamPos.lerpVectors(this.camFly.fromPos, this.camFly.toPos, e);
      this.baseCamTarget.lerpVectors(this.camFly.fromTarget, this.camFly.toTarget, e);
      if (k >= 1.0) this.camFly = null;
    }

    const damp = 1.0 - Math.exp(-step * 3.4);
    this.hoverMouse.x += (this.hoverMouse.tx - this.hoverMouse.x) * damp;
    this.hoverMouse.y += (this.hoverMouse.ty - this.hoverMouse.y) * damp;

    let tPx = 0.016;
    let tPy = 0.009;
    let tYaw = 0.01;
    let tPitch = 0.006;
    if (this.camMode === 'bookOpen') {
      tPx = 0.003;
      tPy = 0.002;
      tYaw = 0.0028;
      tPitch = 0.002;
    } else if (this.camMode === 'works') {
      tPx = 0.005;
      tPy = 0.003;
      tYaw = 0.004;
      tPitch = 0.0028;
    }
    if (this.camFly) {
      tPx *= 0.35;
      tPy *= 0.35;
      tYaw *= 0.35;
      tPitch *= 0.35;
    }
    const ampDamp = 1.0 - Math.exp(-step * 5.0);
    this.parAmp.px += (tPx - this.parAmp.px) * ampDamp;
    this.parAmp.py += (tPy - this.parAmp.py) * ampDamp;
    this.parAmp.yaw += (tYaw - this.parAmp.yaw) * ampDamp;
    this.parAmp.pitch += (tPitch - this.parAmp.pitch) * ampDamp;

    this.camera.position.copy(this.baseCamPos);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.baseCamTarget);

    this._right.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    this._up.set(0, 1, 0).applyQuaternion(this.camera.quaternion);
    this.camera.position
      .addScaledVector(this._right, this.hoverMouse.x * this.parAmp.px)
      .addScaledVector(this._up, this.hoverMouse.y * this.parAmp.py);
    this._qYaw.setFromAxisAngle(this._up, -this.hoverMouse.x * this.parAmp.yaw);
    this._qPitch.setFromAxisAngle(this._right, this.hoverMouse.y * this.parAmp.pitch);
    this.camera.quaternion.premultiply(this._qYaw).premultiply(this._qPitch);
  }

  private renderScene() {
    try {
      this.exploreCtrl?.onBeforeMirrorRender();
      this.planarMirrors?.render(this.renderer, this.scene, this.camera);
    } catch (e) {
      console.error('Mirror render error:', e);
    } finally {
      this.exploreCtrl?.onAfterMirrorRender();
    }
    this.postProcess.render(
      this.renderer,
      this.scene,
      this.camera,
      this.meshEntries,
      this.dustMotes,
    );
  }

  private afterSoftwareDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.timerId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.timerId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.timerId = window.setTimeout(cb, 80);
      }
    };
    this.timerId = window.setTimeout(poll, 5);
  }

  private scheduleNextFrame() {
    if (this.disposed || this.isTabHidden) return;
    this.frameId = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    if (this.disposed || this.isTabHidden) return;
    const dt = Math.min((now - this.lastFrameTime) / 1000, 0.1);
    this.lastFrameTime = now;
    const nowSec = now * 0.001;

    this.moteMat.uniforms.uTime.value = nowSec;
    this.bookRig?.update(dt);
    this.updateCameraFlyAndParallax(dt);
    this.monitorOS?.update(nowSec);
    this.phoneRig?.update(nowSec, dt);
    this.renderScene();

    if (this.isSoftwareGl) {
      this.afterSoftwareDraw(() => {
        if (!this.disposed && !this.isTabHidden) {
          this.frameId = requestAnimationFrame(this.tick);
        }
      });
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  // Public BedroomSceneHandle API
  focusAboutBook() {
    this.camMode = 'bookOpen';
    this.startCameraFly(this.bookOpenCamPos, this.bookOpenCamTarget, 1.1);
    this.bookRig?.openFromHud();
  }

  focusWorksDesktop() {
    if (!this.monitorOS) return;
    this.camMode = 'works';
    this.startCameraFly(this.monitorOS.worksCamPos, this.monitorOS.worksCamTarget, 1.25);
  }

  setPhoneContactsOpen(isOpen: boolean) {
    this.phoneRig?.setOpen(isOpen);
    this.callbacks.onPhoneOpenChange(isOpen);
  }

  isPhoneContactsOpen(): boolean {
    return this.phoneRig?.isOpen() ?? false;
  }

  setExploreMode(enable: boolean, skipReturnFly = false) {
    if (!this.exploreCtrl) return;
    if (enable) {
      this.camFly = null;
      this.camMode = 'explore';
    }
    this.exploreCtrl.setActive(enable, skipReturnFly, (syncedPos, syncedTarget, skipFly) => {
      this.baseCamPos.copy(syncedPos);
      this.baseCamTarget.copy(syncedTarget);
      if (!skipFly) {
        this.camMode = 'default';
        this.startCameraFly(this.defaultCamPos, this.defaultCamTarget, 1.05);
      }
    });
    this.callbacks.onExploreModeChange(this.exploreCtrl.isActive());
  }

  isExploreMode(): boolean {
    return this.exploreCtrl?.isActive() ?? false;
  }

  resetCamera() {
    if (this.isExploreMode()) return;
    this.camFly = null;
    this.camMode = 'default';
    this.baseCamPos.copy(this.defaultCamPos);
    this.baseCamTarget.copy(this.defaultCamTarget);
    this.camera.position.copy(this.defaultCamPos);
    this.controls.target.copy(this.defaultCamTarget);
    this.controls.update();
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.timerId);

    window.removeEventListener('pointermove', this.onWindowPointerMove);
    window.removeEventListener('pointerleave', this.onWindowPointerLeave);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.renderer.domElement.removeEventListener('pointerdown', this.onCanvasPointerDown);
    this.renderer.domElement.removeEventListener('pointerup', this.onCanvasPointerUp);
    this.renderer.domElement.removeEventListener('pointermove', this.onCanvasPointerMove);

    this.bookRig?.dispose();
    this.monitorOS?.dispose();
    this.phoneRig?.dispose();
    this.exploreCtrl?.dispose();
    this.planarMirrors?.dispose();
    this.postProcess.dispose();

    this.moteGeo.dispose();
    this.moteMat.dispose();
    this.normalMatFront.dispose();
    this.normalMatDouble.dispose();
    this.controls.dispose();

    if (this.doorGroup) {
      this.doorGroup.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
          if (Array.isArray(m.material)) {
            m.material.forEach((mat) => mat.dispose());
          } else {
            m.material.dispose();
          }
        }
      });
      this.scene.remove(this.doorGroup);
      this.doorGroup = null;
    }

    if (this.roomRoot) {
      this.scene.remove(this.roomRoot);
    }

    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
