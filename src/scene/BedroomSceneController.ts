import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type {
  BedroomSceneHandle,
  DesktopSyncedState,
  MeshNormalEntry,
  MonitorViewportRect,
  SceneCallbacks,
} from '../types/scene';
import { createPostProcessPipeline, type PostProcessPipeline } from './postProcess';
import { createHardcoverBookRig, type BookRigController } from './bookRig';
import { createCozyKotatsuRig, type KotatsuRigController } from './kotatsuRig';
import { createMedicalShelfRig, type MedicalShelfRigController } from './medicalShelfRig';
import { createPianoRig, type PianoRigController } from './pianoRig';
import { createCornerPropsRig, type CornerPropsRigController } from './cornerPropsRig';
import { createWallFramesRig, type WallFramesRigController } from './wallFramesRig';
import { createMonitorOS, type MonitorOSController } from './monitorOS';
import type { PhoneRigController } from './phoneRig';
import type { ExploreController, ExploreControllerOptions } from './exploreController';
import { createPlanarMirrors, type PlanarMirrorsController } from './planarMirrors';
import { createWindowParallaxView, type WindowParallaxController } from './windowParallax';
import { applyRoomLayout } from './roomLayout';
import { linearHex } from './colorUtils';
import { speakerSpatialAudio } from './speakerSpatialAudio';
import { createTextureRemapPool, type TextureRemapPool } from './textureRemapClient';
import { computeSceneRenderPlan } from './renderDemand';
import {
  computeAdaptedCameraPose,
  getBaseCameraFov,
  isMobileCameraViewport,
  type AdaptedCameraMode,
} from './mobileCamera';
import { isPoseMatch } from './navGuards';
import {
  ABOUT_CAMERA_CLOSE_DUR_SEC,
  ABOUT_CAMERA_OPEN_DUR_SEC,
  computeAboutHudReady,
} from './aboutTiming';

import { acquireWebGLContext } from './webglBackend';
import {
  CORE_PRELOAD_ASSETS,
  SECONDARY_PRELOAD_ASSETS,
  formatMegabytes,
  preloadStartupAssets,
} from './assetPreloader';
import { createGltfLoader } from './gltfLoaderFactory';
import {
  runShaderWarmupSequence,
  warmUpObjectProgressive,
  warmUpObjectShadersAndTextures,
} from './shaderWarmup';
import { pruneDistantShadowFlags } from './shadowBounds';
import { buildStaticNormalBatch, type StaticNormalBatch } from './staticNormalBatch';
import {
  computeLowResMipDimensions,
  createLowResMipTextureProxy,
  swapMaterialTextureReferences,
} from './progressiveTextures';

type PendingHighResTextureTask =
  | {
      kind: 'direct-swap';
      lowResTex: THREE.Texture;
      highResTex: THREE.Texture;
      anisotropy: number;
    }
  | {
      kind: 'remap-upgrade';
      lowResTex: THREE.CanvasTexture;
      srcTex: THREE.Texture;
      srcImg: HTMLImageElement | HTMLCanvasElement | ImageBitmap;
      fullW: number;
      fullH: number;
      remapKind: 'pink' | 'curtain';
      materialName: string;
      anisotropy: number;
      cacheKey?: string;
    }
  | {
      kind: 'doodle-wall-upgrade';
      lowResTex: THREE.CanvasTexture;
      anisotropy: number;
    };

function yieldToMain(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

type CameraMode = 'default' | 'bookOpen' | 'works' | 'explore';

interface CameraFlyState {
  fromPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toPos: THREE.Vector3;
  toTarget: THREE.Vector3;
  t: number;
  dur: number;
}

export class BedroomSceneController implements BedroomSceneHandle {
  private container: HTMLDivElement;
  private callbacks: SceneCallbacks;
  private isSoftwareGl: boolean;
  private activeRemapPool: TextureRemapPool | null = null;
  private scene: THREE.Scene;
  private renderer: THREE.WebGLRenderer;
  private camera: THREE.PerspectiveCamera;
  private postProcess: PostProcessPipeline;
  private dustMotes: THREE.Points;
  private moteGeo: THREE.BufferGeometry;
  private moteMat: THREE.ShaderMaterial;
  private meshEntries: MeshNormalEntry[] = [];
  private normalPassHidden: THREE.Object3D[] = [];
  private staticNormalBatch: StaticNormalBatch | null = null;
  private exploreAvatarGroup: THREE.Group | null = null;

  private normalMatFront: THREE.MeshNormalMaterial;
  private normalMatDouble: THREE.MeshNormalMaterial;
  private normalMaskMat: THREE.ShaderMaterial;
  private roomRoot: THREE.Object3D | null = null;
  private doorGroup: THREE.Group | null = null;
  private hemiLight: THREE.HemisphereLight;
  private ambientLight: THREE.AmbientLight;
  private windowSun: THREE.SpotLight;

  private bookRig: BookRigController | null = null;
  private kotatsuRig: KotatsuRigController | null = null;
  private medicalShelfRig: MedicalShelfRigController | null = null;
  private pianoRig: PianoRigController | null = null;
  private cornerPropsRig: CornerPropsRigController | null = null;
  private wallFramesRig: WallFramesRigController | null = null;
  private monitorOS: MonitorOSController | null = null;
  private phoneRig: PhoneRigController | null = null;
  private phoneRigPromise: Promise<PhoneRigController | null> | null = null;
  private desiredPhoneOpen = false;
  private pendingPhoneToast: string | null = null;
  private exploreCtrl: ExploreController | null = null;
  private exploreCtrlOptions: ExploreControllerOptions | null = null;
  private exploreCtrlPromise: Promise<ExploreController | null> | null = null;
  private desiredExploreActive = false;
  private desiredExploreSkipReturnFly = false;
  private planarMirrors: PlanarMirrorsController | null = null;
  private windowParallax: WindowParallaxController | null = null;

  private defaultCamPos = new THREE.Vector3(1.62, 1.56, 1.78);
  private defaultCamTarget = new THREE.Vector3(-0.95, 1.15, -0.52);
  private bookOpenCamPos = new THREE.Vector3(0.985, 0.60, -0.019);
  private bookOpenCamTarget = new THREE.Vector3(0.985, 0.386, -0.027);

  private baseCamPos = new THREE.Vector3(1.62, 1.56, 1.78);
  private baseCamTarget = new THREE.Vector3(-0.95, 1.15, -0.52);
  private camMode: CameraMode = 'default';
  private camFly: CameraFlyState | null = null;
  private camFlyBuffer: CameraFlyState = {
    fromPos: new THREE.Vector3(),
    fromTarget: new THREE.Vector3(),
    toPos: new THREE.Vector3(),
    toTarget: new THREE.Vector3(),
    t: 0,
    dur: 1.05,
  };
  private lastMonitorRect: MonitorViewportRect | null = null;
  private viewportW = window.innerWidth;
  private viewportH = window.innerHeight;
  private viewportSizeScratch = {
    width: window.innerWidth,
    height: window.innerHeight,
  };
  private canvasRect = {
    left: 0,
    top: 0,
    width: window.innerWidth,
    height: window.innerHeight,
  };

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
  private resizeRafId = 0;
  private timerId = 0;
  private lastFrameTime = performance.now();
  private isTabHidden = false;
  private isOccluded = false;
  private disposed = false;
  private worksSettledFrames = 0;
  private idleSettledFrames = 0;
  private softwareSleepPending = false;
  private sceneDirty = true;
  private avatarPreloadTimerId = 0;
  private avatarWarmupTimerId = 0;
  private loadFinishTimerId = 0;
  private introRevealSafetyTimerId = 0;
  private isIntroRevealing = false;
  private postRevealStarted = false;
  private stage2InteractionTriggered = false;
  private removeStage2InteractionListeners: (() => void) | null = null;
  private secondaryTimerIds: number[] = [];
  private maxAniso = 4;
  private preloadAbort = new AbortController();
  private sceneLoaded = false;
  private statueMeshes: THREE.Mesh[] = [];
  private statueHitBox: THREE.Box3 | null = null;
  private statueRaycaster = new THREE.Raycaster();
  private statuePointer = new THREE.Vector2();
  private statueHitPoint = new THREE.Vector3();
  private perfLastEmitTime = performance.now();
  private perfSampleFrames = 0;
  private perfWorkMsAcc = 0;
  private lastEmittedFps = -1;
  private lastEmittedCpu = -1;
  private lastEmittedAboutHudReady = false;
  private lastNavActionTime = -10000;

  private markNavAction() {
    this.lastNavActionTime = performance.now();
  }

  private syncAboutHudReady() {
    const isReady = computeAboutHudReady({
      camMode: this.camMode,
      bookPage: this.bookRig?.getPageState().page ?? 0,
      bookOpenProgress: this.bookRig?.getOpenProgress() ?? 0,
      isCameraFlying: this.camFly !== null,
      camFlyProgress: this.camFly ? Math.min(1, this.camFly.t) : 1,
    });
    if (isReady !== this.lastEmittedAboutHudReady) {
      this.lastEmittedAboutHudReady = isReady;
      this.callbacks.onAboutHudReadyChange?.(isReady);
    }
  }

  private isNavTransitionActive = (): boolean => {
    const phoneProg = this.phoneRig?.getProgress() ?? 0;
    const isPhoneAnimating = phoneProg > 0.005 && phoneProg < 0.995;
    const inNavCooldown = performance.now() - this.lastNavActionTime < 1400;
    return (
      this.isIntroRevealing ||
      inNavCooldown ||
      this.camFly !== null ||
      (this.bookRig?.isAnimating() ?? false) ||
      isPhoneAnimating ||
      this.monitorOS?.getPowerState() === 'booting'
    );
  };

  private handleBeforeMirrorRender = () => {
    this.exploreCtrl?.onBeforeMirrorRender();
  };

  private handleAfterMirrorRender = () => {
    this.exploreCtrl?.onAfterMirrorRender();
  };

  private syncDynamicNormalSubtrees() {
    if (this.disposed) return;
    if (this.staticNormalBatch) {
      this.staticNormalBatch.syncDynamicSubtrees(this.meshEntries, [
        this.bookRig?.group,
        this.phoneRig?.group,
        this.exploreAvatarGroup,
      ]);
      this.postProcess.invalidateGeometryBuffers();
    } else if (this.sceneLoaded) {
      this.rebuildStaticNormalBatch();
    }
  }

  private rebuildStaticNormalBatch() {
    if (this.disposed || this.meshEntries.length === 0) return;
    this.staticNormalBatch?.dispose();
    this.staticNormalBatch = buildStaticNormalBatch({
      meshEntries: this.meshEntries,
      normalMatFront: this.normalMatFront,
      normalMatDouble: this.normalMatDouble,
      dynamicRoots: [
        this.bookRig?.group,
        this.phoneRig?.group,
        this.exploreAvatarGroup,
      ],
      hiddenObjects: this.normalPassHidden,
    });
    this.postProcess.invalidateGeometryBuffers();
  }

  private handleStaticPropAssetLoaded = () => {
    if (this.sceneLoaded) {
      this.rebuildStaticNormalBatch();
    }
    this.markSceneDirty(true);
  };

  private warmUpAvatarShaders(avatarGroup: THREE.Group, markRenderReady: () => void) {
    if (this.disposed) return;
    this.exploreAvatarGroup = avatarGroup;
    this.syncDynamicNormalSubtrees();
    const runWarmup = () => {
      if (this.disposed) return;
      void warmUpObjectProgressive(
        this.renderer,
        avatarGroup,
        this.camera,
        this.scene,
        {
          isSoftwareGl: this.isSoftwareGl,
          isDisposed: () => this.disposed,
          shouldPause: () => !this.isExploreMode() && this.isNavTransitionActive(),
          enableLayers: [1, 2],
          textureBatchSize: 3,
          yieldEveryPrograms: 1,
        },
      ).finally(() => {
        if (!this.disposed) {
          markRenderReady();
          this.markSceneDirty(false);
        }
      });
    };

    this.avatarWarmupTimerId = window.setTimeout(runWarmup, 0);
  }

  private wakeFromSoftwareIdle() {
    if (
      !this.sceneLoaded ||
      !this.isSoftwareGl ||
      !this.softwareSleepPending ||
      this.disposed ||
      this.isTabHidden
    ) {
      return;
    }
    this.softwareSleepPending = false;
    window.clearTimeout(this.timerId);
    this.frameId = requestAnimationFrame(this.tick);
  }

  private markSceneDirty(invalidateMirrors = false) {
    this.sceneDirty = true;
    this.worksSettledFrames = 0;
    this.idleSettledFrames = 0;
    this.postProcess.invalidateStaticBackdrop();
    if (invalidateMirrors) {
      this.planarMirrors?.invalidate();
      this.postProcess.invalidateGeometryBuffers();
    }
    this.wakeFromSoftwareIdle();
  }

  private onWebGLContextLost = (e: Event) => {
    e.preventDefault();
    this.callbacks.onWebGLError?.('WebGL graphics context was interrupted.');
  };

  private onWebGLContextRestored = () => {
    this.callbacks.onWebGLError?.(null);
    this.markSceneDirty(true);
  };

  constructor(container: HTMLDivElement, callbacks: SceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    // Scene & Renderer
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xf6d8e2);

    THREE.Cache.enabled = true;

    const canvas = document.createElement('canvas');
    // Pass 3 renders an opaque fullscreen triangle to the default backbuffer with depthTest/depthWrite off,
    // so disabling alpha, depth, and stencil on the swapchain saves VRAM and enables opaque browser compositing.
    const acquired = acquireWebGLContext(canvas, {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
    });
    if (!acquired) {
      throw new Error('Unable to initialize WebGL on either GPU or CPU.');
    }

    this.isSoftwareGl = acquired.isSoftwareGl;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      context: acquired.gl,
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: this.isSoftwareGl ? 'default' : 'high-performance',
    });
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
    const dpr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // Windowsill sunlight & props are static: bake shadow map once instead of re-rendering 60x/sec
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.domElement.addEventListener('webglcontextlost', this.onWebGLContextLost, false);
    this.renderer.domElement.addEventListener(
      'webglcontextrestored',
      this.onWebGLContextRestored,
      false,
    );
    this.container.appendChild(this.renderer.domElement);

    // Camera (driven by hover parallax, scripted views, and Explore mode)
    this.camera = new THREE.PerspectiveCamera(
      getBaseCameraFov(window.innerWidth, window.innerHeight),
      window.innerWidth / window.innerHeight,
      0.04,
      45,
    );
    this.camera.layers.enable(2);
    this.scene.add(this.camera);
    this.camera.position.copy(this.defaultCamPos);
    this.camera.lookAt(this.defaultCamTarget);

    // Post-processing pipeline
    const rtWidth = Math.max(1, Math.floor(window.innerWidth * dpr));
    const rtHeight = Math.max(1, Math.floor(window.innerHeight * dpr));
    this.postProcess = createPostProcessPipeline(
      this.renderer,
      this.camera,
      rtWidth,
      rtHeight,
      this.isSoftwareGl,
    );

    // Cozy, even rose-plum ambient lighting (matte room with zero washed-out walls or stray reflections)
    this.hemiLight = new THREE.HemisphereLight(
      linearHex(0xffeef0),
      linearHex(0x9a677c),
      0.52 * Math.PI,
    );
    this.scene.add(this.hemiLight);

    this.ambientLight = new THREE.AmbientLight(linearHex(0xe2b4c4), 0.22 * Math.PI);
    this.scene.add(this.ambientLight);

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
        varying float vAlpha;
        void main() {
          vAlpha = (0.5 + 0.5 * sin(uTime * 1.8 + aPhase)) * 0.38;
          vec3 p = position + vec3(sin(uTime * 0.35 + aPhase) * 0.05, cos(uTime * 0.28 + aPhase) * 0.05, 0.0);
          vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp(10.0 / -mvPosition.z, 1.8, 4.5);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        void main() {
          vec2 d = gl_PointCoord - vec2(0.5);
          float dSq = dot(d, d);
          if (dSq > 0.25) discard;
          float t = 1.0 - sqrt(dSq) * 2.0;
          gl_FragColor = vec4(1.0, 0.96, 0.94, t * t * vAlpha);
        }
      `,
    });
    this.dustMotes = new THREE.Points(this.moteGeo, this.moteMat);
    this.scene.add(this.dustMotes);

    this.normalMatFront = new THREE.MeshNormalMaterial({ side: THREE.FrontSide });
    this.normalMatDouble = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
    this.normalMaskMat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        void main() {
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        void main() {
          gl_FragColor = vec4(0.5, 0.5, 1.0, 1.0);
        }
      `,
      side: THREE.DoubleSide,
      depthTest: true,
      depthWrite: true,
      transparent: false,
    });

    this.bindEvents();
    this.refreshCanvasRect();
    this.loadRoom();
  }

  private refreshCanvasRect() {
    this.canvasRect.left = 0;
    this.canvasRect.top = 0;
    this.canvasRect.width = this.viewportW || window.innerWidth || 1;
    this.canvasRect.height = this.viewportH || window.innerHeight || 1;
  }

  private bindEvents() {
    window.addEventListener('pointermove', this.onWindowPointerMove, { passive: true });
    window.addEventListener('pointerleave', this.onWindowPointerLeave, { passive: true });
    window.addEventListener('resize', this.onResize, { passive: true });
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.renderer.domElement.addEventListener('pointerdown', this.onCanvasPointerDown, { passive: true });
    this.renderer.domElement.addEventListener('pointerup', this.onCanvasPointerUp, { passive: true });
    this.renderer.domElement.addEventListener('pointermove', this.onCanvasPointerMove, { passive: true });
  }

  private onVisibilityChange = () => {
    this.isTabHidden = document.hidden;
    if (this.isTabHidden) {
      cancelAnimationFrame(this.frameId);
      window.clearTimeout(this.timerId);
    } else if (!this.disposed && this.sceneLoaded) {
      const now = performance.now();
      this.lastFrameTime = now;
      this.perfLastEmitTime = now;
      this.perfSampleFrames = 0;
      this.perfWorkMsAcc = 0;
      this.markSceneDirty();
      this.scheduleNextFrame();
    }
  };

  private onWindowPointerMove = (e: PointerEvent) => {
    if (this.isOccluded || this.camMode === 'works' || this.isExploreMode()) return;
    this.hoverMouse.tx = (e.clientX / Math.max(1, this.viewportW)) * 2 - 1;
    this.hoverMouse.ty = -((e.clientY / Math.max(1, this.viewportH)) * 2 - 1);
    this.idleSettledFrames = 0;
    this.wakeFromSoftwareIdle();
  };

  private onWindowPointerLeave = () => {
    if (this.isOccluded || this.camMode === 'works' || this.isExploreMode()) return;
    this.hoverMouse.tx = 0;
    this.hoverMouse.ty = 0;
    this.idleSettledFrames = 0;
    this.wakeFromSoftwareIdle();
  };

  private onCanvasPointerDown = (e: PointerEvent) => {
    this.downX = e.clientX;
    this.downY = e.clientY;
    this.idleSettledFrames = 0;
    this.wakeFromSoftwareIdle();
  };

  private onCanvasPointerUp = (e: PointerEvent) => {
    const isLocked =
      this.isExploreMode() && document.pointerLockElement === this.renderer.domElement;
    const dx = e.clientX - this.downX;
    const dy = e.clientY - this.downY;
    const dist = isLocked ? 0 : Math.hypot(dx, dy);

    // Allow horizontal swipe left/right on mobile to flip open diary pages smoothly
    if (
      !isLocked &&
      this.camMode === 'bookOpen' &&
      !this.isPhoneBlockingMonitor() &&
      isMobileCameraViewport(window.innerWidth, window.innerHeight) &&
      Math.abs(dx) >= 34 &&
      Math.abs(dx) > Math.abs(dy) * 1.25
    ) {
      if (this.bookRig?.turnPage(dx < 0 ? 'next' : 'prev')) {
        this.markSceneDirty();
      }
      return;
    }

    if (dist >= 6) return;

    const px = isLocked ? window.innerWidth * 0.5 : e.clientX;
    const py = isLocked ? window.innerHeight * 0.5 : e.clientY;

    // 1. Smartphone Contacts screen (exclusive when raised/closing — never fall through to monitor/book behind it)
    if (this.isPhoneBlockingMonitor()) {
      if (this.phoneRig?.handlePointerUp(px, py)) {
        return;
      }
      if (
        !isLocked &&
        this.isPhoneContactsOpen() &&
        !this.phoneRig?.hitBody(px, py)
      ) {
        this.setPhoneContactsOpen(false);
      }
      return;
    }

    // 2. Desktop Monitor OS icons (interactive in Default and Explore; in Works mode DesktopMonitorOverlay handles all clicks)
    if (this.camMode !== 'works' && this.monitorOS) {
      const monHit = this.monitorOS.inspectPointerUp(px, py);
      if (monHit.handledIcon) {
        return;
      }
      // Clicking anywhere on the monitor screen while viewing the 3D world zooms into Works desktop mode
      if (monHit.hitScreen) {
        if (this.isExploreMode()) this.setExploreMode(false, true);
        this.setPhoneContactsOpen(false);
        this.focusWorksDesktop();
        return;
      }
    }

    // 3. Hardcover Book
    if (!this.isExploreMode()) {
      if (this.bookRig?.handlePointerUp(px, py)) {
        return;
      }
      if (this.camMode === 'bookOpen' && !this.bookRig?.hitTest(px, py)) {
        this.resetCamera();
        return;
      }
    } else if (this.bookRig?.hitTest(px, py)) {
      this.setExploreMode(false, true);
      this.setPhoneContactsOpen(false);
      this.focusAboutBook();
      return;
    }

    // 4. Raiden Shogun statue on the windowsill -> enter Explore mode directly
    if (!this.isExploreMode() && this.camMode === 'default' && this.hitStatue(px, py)) {
      this.setPhoneContactsOpen(false);
      this.setExploreMode(true, false);
      return;
    }
  };

  private hitStatue(clientX: number, clientY: number): boolean {
    if (this.statueMeshes.length === 0 && !this.statueHitBox) return false;
    const w = this.canvasRect.width || window.innerWidth;
    const h = this.canvasRect.height || window.innerHeight;
    if (w <= 0 || h <= 0) return false;
    this.statuePointer.x = ((clientX - this.canvasRect.left) / w) * 2 - 1;
    this.statuePointer.y = -((clientY - this.canvasRect.top) / h) * 2 + 1;
    this.statueRaycaster.setFromCamera(this.statuePointer, this.camera);
    if (
      this.statueHitBox &&
      this.statueRaycaster.ray.intersectBox(this.statueHitBox, this.statueHitPoint) === null
    ) {
      return false;
    }
    if (this.statueMeshes.length > 0) {
      return this.statueRaycaster.intersectObjects(this.statueMeshes, false).length > 0;
    }
    return this.statueHitBox !== null;
  }

  private onCanvasPointerMove = (e: PointerEvent) => {
    if (e.buttons !== 0 || this.camFly !== null) return;
    if (
      this.camMode === 'works' &&
      this.lastMonitorRect !== null &&
      !this.isPhoneBlockingMonitor()
    ) {
      return;
    }

    const now = performance.now();
    if (now - this.lastHoverCheck < 24) return;
    this.lastHoverCheck = now;

    const isExplore = this.isExploreMode();
    const isLocked = isExplore && document.pointerLockElement === this.renderer.domElement;
    const px = isLocked ? this.viewportW * 0.5 : e.clientX;
    const py = isLocked ? this.viewportH * 0.5 : e.clientY;

    if (this.isPhoneBlockingMonitor()) {
      const hitPhone = this.phoneRig?.handlePointerMove(px, py) ?? false;
      this.renderer.domElement.style.cursor = hitPhone ? 'pointer' : 'default';
      return;
    }

    const monHover =
      this.camMode !== 'bookOpen' && this.camMode !== 'works' && this.monitorOS
        ? this.monitorOS.inspectPointerMove(px, py)
        : { hitScreen: false, hitIcon: false };
    const hitMonitorIcon = monHover.hitIcon;
    const hitMonitorScreen = !hitMonitorIcon && monHover.hitScreen;
    const hitCert =
      !hitMonitorIcon && !hitMonitorScreen && this.camMode === 'bookOpen' && this.bookRig
        ? this.bookRig.hitCertificate(px, py) !== null
        : false;
    const hitBook =
      !hitMonitorIcon && !hitMonitorScreen && !hitCert && this.camMode !== 'works' && this.bookRig
        ? this.bookRig.hitTest(px, py) !== null
        : false;
    const hitStatue =
      !hitMonitorIcon &&
      !hitMonitorScreen &&
      !hitCert &&
      !hitBook &&
      !isExplore &&
      this.camMode === 'default'
        ? this.hitStatue(px, py)
        : false;

    const hasHit = hitMonitorIcon || hitMonitorScreen || hitBook || hitCert || hitStatue;
    if (isExplore) {
      this.renderer.domElement.style.cursor = hasHit ? 'pointer' : 'grab';
    } else if (hitCert) {
      this.renderer.domElement.style.cursor = 'zoom-in';
    } else {
      this.renderer.domElement.style.cursor = hasHit ? 'pointer' : 'default';
    }
  };

  private getAdaptedPose(mode: AdaptedCameraMode) {
    const w = this.viewportW;
    const h = this.viewportH;
    const fov = getBaseCameraFov(w, h);
    if (mode === 'bookOpen') {
      return computeAdaptedCameraPose('bookOpen', this.bookOpenCamPos, this.bookOpenCamTarget, w, h, fov);
    }
    if (mode === 'works' && this.monitorOS) {
      const useMobileAppsPose = isMobileCameraViewport(w, h);
      const basePos = useMobileAppsPose
        ? this.monitorOS.mobileWorksCamPos
        : this.monitorOS.worksCamPos;
      const baseTarget = useMobileAppsPose
        ? this.monitorOS.mobileWorksCamTarget
        : this.monitorOS.worksCamTarget;
      return computeAdaptedCameraPose('works', basePos, baseTarget, w, h, fov);
    }
    return computeAdaptedCameraPose('default', this.defaultCamPos, this.defaultCamTarget, w, h, fov);
  }

  private onResize = () => {
    if (this.resizeRafId) return;
    this.resizeRafId = requestAnimationFrame(() => {
      this.resizeRafId = 0;
      if (!this.disposed) {
        this.applyResize();
      }
    });
  };

  private applyResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.viewportW = w;
    this.viewportH = h;
    this.refreshCanvasRect();
    const p = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    const nextBaseFov = getBaseCameraFov(w, h);
    this.camera.aspect = w / h;
    if ((this.phoneRig?.getProgress() ?? 0) <= 0.005) {
      this.camera.fov = nextBaseFov;
    }
    this.camera.updateProjectionMatrix();
    this.bookRig?.syncViewportMode();
    if (this.camMode !== 'explore') {
      const adapted = this.getAdaptedPose(this.camMode);
      if (this.camFly) {
        this.camFly.toPos.copy(adapted.pos);
        this.camFly.toTarget.copy(adapted.target);
      } else {
        this.baseCamPos.copy(adapted.pos);
        this.baseCamTarget.copy(adapted.target);
        this.camera.position.copy(adapted.pos);
        this.camera.lookAt(adapted.target);
      }
    }
    this.renderer.setPixelRatio(p);
    this.renderer.setSize(w, h);
    const rtWidth = Math.max(1, Math.floor(w * p));
    const rtHeight = Math.max(1, Math.floor(h * p));
    this.postProcess.resize(rtWidth, rtHeight);
    this.planarMirrors?.resize(rtWidth, rtHeight);
    this.markSceneDirty();
  }

  private startCameraFly(toPos: THREE.Vector3, toTarget: THREE.Vector3, durationSec = 1.15) {
    this.markNavAction();
    this.camFlyBuffer.fromPos.copy(this.baseCamPos);
    this.camFlyBuffer.fromTarget.copy(this.baseCamTarget);
    this.camFlyBuffer.toPos.copy(toPos);
    this.camFlyBuffer.toTarget.copy(toTarget);
    this.camFlyBuffer.t = 0;
    this.camFlyBuffer.dur = durationSec;
    this.camFly = this.camFlyBuffer;
  }

  private ensurePhoneRig(): Promise<PhoneRigController | null> {
    if (this.phoneRig) return Promise.resolve(this.phoneRig);
    if (this.disposed) return Promise.resolve(null);
    if (!this.phoneRigPromise) {
      this.phoneRigPromise = import('./phoneRig')
        .then(({ createPhoneRig }) => {
          if (this.disposed) return null;
          if (!this.phoneRig) {
            this.phoneRig = createPhoneRig({
              camera: this.camera,
              domElement: this.renderer.domElement,
              maxAniso: this.maxAniso,
              normalMaskMat: this.normalMaskMat,
              meshEntries: this.meshEntries,
              normalPassHidden: this.normalPassHidden,
              onDismiss: () => {
                this.desiredPhoneOpen = false;
                this.markSceneDirty();
                this.callbacks.onPhoneOpenChange(false);
              },
              onOpenLetterPrompt: () => {
                if (document.pointerLockElement) {
                  document.exitPointerLock();
                }
                this.callbacks.onOpenLetterPrompt?.();
              },
              getBaseFov: () => getBaseCameraFov(this.viewportW, this.viewportH),
              getViewportSize: () => {
                this.viewportSizeScratch.width = this.viewportW;
                this.viewportSizeScratch.height = this.viewportH;
                return this.viewportSizeScratch;
              },
              onAssetReady: (phoneRoot) => {
                if (this.disposed) return;
                this.syncDynamicNormalSubtrees();
                void warmUpObjectShadersAndTextures(
                  this.renderer,
                  phoneRoot,
                  this.camera,
                  this.scene,
                  {
                    isSoftwareGl: this.isSoftwareGl,
                    isDisposed: () => this.disposed,
                    shouldPause: this.isNavTransitionActive,
                    forceVisible: true,
                    enableLayer: 2,
                    textureBatchSize: 4,
                  },
                );
              },
            });
            this.syncDynamicNormalSubtrees();
            if (this.desiredPhoneOpen) {
              this.phoneRig.setOpen(true);
              this.markSceneDirty();
            }
            if (this.pendingPhoneToast) {
              const msg = this.pendingPhoneToast;
              this.pendingPhoneToast = null;
              this.phoneRig.showToast(msg);
              this.markSceneDirty();
            }
          }
          return this.phoneRig;
        })
        .catch((err) => {
          console.error('Failed to load phoneRig chunk:', err);
          this.phoneRigPromise = null;
          return null;
        });
    }
    return this.phoneRigPromise;
  }

  private ensureExploreController(): Promise<ExploreController | null> {
    if (this.exploreCtrl) return Promise.resolve(this.exploreCtrl);
    if (this.disposed || !this.exploreCtrlOptions) return Promise.resolve(null);
    if (!this.exploreCtrlPromise) {
      const options = this.exploreCtrlOptions;
      this.exploreCtrlPromise = import('./exploreController')
        .then(({ createExploreController }) => {
          if (this.disposed) return null;
          if (!this.exploreCtrl) {
            this.exploreCtrl = createExploreController(options);
            if (this.desiredExploreActive) {
              this.applyExploreMode(true, this.desiredExploreSkipReturnFly);
            }
          }
          return this.exploreCtrl;
        })
        .catch((err) => {
          console.error('Failed to load exploreController chunk:', err);
          this.exploreCtrlPromise = null;
          return null;
        });
    }
    return this.exploreCtrlPromise;
  }

  private armStage2OnFirstInteraction() {
    if (this.disposed || this.stage2InteractionTriggered || this.removeStage2InteractionListeners) {
      return;
    }

    let idleFallbackTimerId = 0;

    const cleanup = () => {
      if (idleFallbackTimerId !== 0) {
        window.clearTimeout(idleFallbackTimerId);
        idleFallbackTimerId = 0;
      }
      window.removeEventListener('pointerdown', onFirstInteraction);
      window.removeEventListener('keydown', onFirstInteraction);
      window.removeEventListener('touchstart', onFirstInteraction);
      this.removeStage2InteractionListeners = null;
    };

    const runStage2StreamWhenIdle = () => {
      if (this.disposed) return;
      if (this.isNavTransitionActive()) {
        const retryId = window.setTimeout(runStage2StreamWhenIdle, 250);
        this.secondaryTimerIds.push(retryId);
        return;
      }
      void preloadStartupAssets(
        () => undefined,
        this.preloadAbort.signal,
        SECONDARY_PRELOAD_ASSETS,
      ).then(() => {
        if (!this.disposed) {
          this.streamSecondaryProps();
        }
      });
    };

    const onFirstInteraction = () => {
      if (this.disposed || this.stage2InteractionTriggered) return;
      this.stage2InteractionTriggered = true;
      cleanup();

      // Defer Stage 2 off-screen assets until any initial navigation flight has settled
      const startId = window.setTimeout(runStage2StreamWhenIdle, 1450);
      this.secondaryTimerIds.push(startId);
    };

    this.removeStage2InteractionListeners = cleanup;
    idleFallbackTimerId = window.setTimeout(onFirstInteraction, 1800);
    window.addEventListener('pointerdown', onFirstInteraction, { passive: true, once: true });
    window.addEventListener('keydown', onFirstInteraction, { passive: true, once: true });
    window.addEventListener('touchstart', onFirstInteraction, { passive: true, once: true });
  }

  private streamSecondaryProps() {
    if (this.disposed) return;

    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    };
    const scheduleIdleStep = (delayMs: number, fn: () => void, idleTimeout = 900) => {
      const attempt = () => {
        if (this.disposed) return;
        if (this.isNavTransitionActive()) {
          const retryId = window.setTimeout(attempt, 180);
          this.secondaryTimerIds.push(retryId);
          return;
        }
        if (typeof w.requestIdleCallback === 'function') {
          w.requestIdleCallback(() => {
            if (this.disposed) return;
            if (this.isNavTransitionActive()) {
              const retryId = window.setTimeout(attempt, 180);
              this.secondaryTimerIds.push(retryId);
              return;
            }
            fn();
          }, { timeout: idleTimeout });
        } else {
          fn();
        }
      };
      const id = window.setTimeout(attempt, delayMs);
      this.secondaryTimerIds.push(id);
    };

    // Pre-warm desktop monitor app icons & cached base layer after first interaction
    scheduleIdleStep(120, () => {
      this.monitorOS?.warmIcons();
    });

    // Pre-initialize & warm off-screen interactive Contacts smartphone rig cleanly in background
    scheduleIdleStep(220, () => {
      void this.ensurePhoneRig();
    });

    // Preload off-screen Explore controller + avatar GLB + SkinnedMesh shaders cleanly in background
    scheduleIdleStep(650, () => {
      void this.ensureExploreController().then((ctrl) => {
        if (!this.disposed) {
          ctrl?.preload();
        }
      });
    });
  }

  private loadRoom() {
    this.callbacks.onProgress(0, 'Preparing 3D assets...');
    // Software WebGL emulates anisotropic filtering in CPU loops (up to 8x texel fetches/fragment);
    // keep trilinear mipmaps with anisotropy=1 on CPU-only hardware, and full hardware AF on GPUs.
    const maxAniso = this.isSoftwareGl
      ? 1
      : this.renderer.capabilities.getMaxAnisotropy
        ? this.renderer.capabilities.getMaxAnisotropy()
        : 4;
    this.maxAniso = maxAniso;

    void (async () => {
      let lastReportedPct = 0;
      const emitMonotonicProgress = (pct: number, label: string) => {
        if (this.disposed) return;
        const clamped = Math.max(lastReportedPct, Math.min(100, Math.round(pct)));
        lastReportedPct = clamped;
        this.callbacks.onProgress(clamped, label);
      };

      // Stage 1 (0% -> 72%): Real streaming download of compressed core bedroom architecture & centerpiece furniture
      await preloadStartupAssets(
        (snap) => {
          const pct = Math.round(snap.fraction * 72);
          const label = `Preloading ${snap.activeLabel.toLowerCase()} (${formatMegabytes(snap.loadedBytes)} / ${formatMegabytes(snap.totalBytes)} MB)`;
          emitMonotonicProgress(pct, label);
        },
        this.preloadAbort.signal,
        CORE_PRELOAD_ASSETS,
      );

      if (this.disposed) return;

      emitMonotonicProgress(74, 'Parsing bedroom architecture...');
      await yieldToMain();
      if (this.disposed) return;

      // Stage 1 Assembly (74% -> 90%): Core room + window sky + kotatsu centerpiece + upright piano
      const rigManager = new THREE.LoadingManager();
      let sceneFinalized = false;
      let rigAssetsReady = false;
      let rigsConstructed = false;

      const tryFinalize = () => {
        if (rigAssetsReady && rigsConstructed) {
          void finalizeLoadedScene();
        }
      };

      const finalizeLoadedScene = async () => {
        if (sceneFinalized || this.disposed) return;
        sceneFinalized = true;
        window.clearTimeout(this.loadFinishTimerId);

        await Promise.all([
          this.medicalShelfRig?.waitReady(),
          this.wallFramesRig?.waitReady(),
        ]);
        if (this.disposed) return;

        // Exclude non-depth-writing transparent props from Pass 2 (normalRT) so they never pollute outlines
        if (this.kotatsuRig?.steamMesh) {
          this.normalPassHidden.push(this.kotatsuRig.steamMesh);
        }
        if (this.medicalShelfRig?.transparentMeshes.length) {
          for (let i = 0; i < this.medicalShelfRig.transparentMeshes.length; i++) {
            this.normalPassHidden.push(this.medicalShelfRig.transparentMeshes[i]);
          }
        }

        // Update matrices, prune shadow-map flags outside windowSun range (1.72m),
        // and freeze static scene transforms so Three.js skips redundant recomposes & PCF shadow sampling.
        this.roomRoot?.updateMatrixWorld(true);
        this.doorGroup?.updateMatrixWorld(true);
        this.kotatsuRig?.group.updateMatrixWorld(true);
        this.bookRig?.group.updateMatrixWorld(true);

        this.windowSun.updateMatrixWorld(true);
        pruneDistantShadowFlags(
          [this.roomRoot, this.doorGroup, this.kotatsuRig?.group, this.bookRig?.group],
          this.windowSun.position,
          this.windowSun.distance + 0.14,
        );

        this.hemiLight.updateMatrixWorld(true);
        this.hemiLight.matrixAutoUpdate = false;
        this.ambientLight.updateMatrixWorld(true);
        this.ambientLight.matrixAutoUpdate = false;
        this.windowSun.matrixAutoUpdate = false;
        this.windowSun.target.updateMatrixWorld(true);
        this.windowSun.target.matrixAutoUpdate = false;
        this.dustMotes.updateMatrixWorld(true);
        this.dustMotes.matrixAutoUpdate = false;

        const freezeSubtreeMatrices = (root: THREE.Object3D | null | undefined) => {
          if (!root) return;
          root.traverse((obj) => {
            obj.matrixAutoUpdate = false;
          });
        };
        freezeSubtreeMatrices(this.roomRoot);
        freezeSubtreeMatrices(this.doorGroup);
        freezeSubtreeMatrices(this.kotatsuRig?.group);
        freezeSubtreeMatrices(this.bookRig?.group);

        // Losslessly collapse all static solid meshes into <=2 world-baked draw calls for Pass 2 (normalRT)
        this.rebuildStaticNormalBatch();

        // Pre-position rigs & uniforms before shader warm-up so every pass warms with accurate matrices
        const warmupNowSec = performance.now() * 0.001;
        this.moteMat.uniforms.uTime.value = warmupNowSec;
        this.kotatsuRig?.update(warmupNowSec);
        this.bookRig?.update(0);
        this.updateCameraFlyAndParallax(0, 0);

        // Multi-stage GPU Shader Warm-Up (90% -> 99%):
        // Compiles scene lit/shadow shaders, uploads all room textures (including off-frustum),
        // compiles & warms cel-shading view-space normal outline + 5 post-process passes,
        // compiles & warms the planar mirror shader + 4x-MSAA reflection FBO, and flushes GPU queue.
        await runShaderWarmupSequence({
          renderer: this.renderer,
          scene: this.scene,
          camera: this.camera,
          postProcess: this.postProcess,
          planarMirrors: this.planarMirrors,
          meshEntries: this.meshEntries,
          dustMotes: this.dustMotes,
          normalPassHidden: this.normalPassHidden,
          normalBatch: this.staticNormalBatch,
          isSoftwareGl: this.isSoftwareGl,
          isDisposed: () => this.disposed,
          startPct: 90,
          endPct: 99,
          onStageProgress: (pct, label) => emitMonotonicProgress(pct, label),
        });
        if (this.disposed) return;

        // Render the real first frame at the initial camera pose on a 100% warm GPU before dismissing the loader
        this.markSceneDirty();
        const readyNowSec = performance.now() * 0.001;
        this.moteMat.uniforms.uTime.value = readyNowSec;
        this.kotatsuRig?.update(readyNowSec);
        this.bookRig?.update(0);
        this.updateCameraFlyAndParallax(0, 0);
        this.renderScene();
        this.sceneDirty = false;

        emitMonotonicProgress(100, 'Ready');
        this.sceneLoaded = true;
        this.lastFrameTime = performance.now();
        this.perfLastEmitTime = this.lastFrameTime;
        this.scheduleNextFrame();
        this.isIntroRevealing = true;
        this.introRevealSafetyTimerId = window.setTimeout(() => {
          this.notifyRevealComplete();
        }, this.isSoftwareGl ? 8000 : 4500);
        requestAnimationFrame(() => {
          if (!this.disposed) {
            this.callbacks.onLoaded();
          }
        });
      };

      rigManager.onProgress = (_url, itemsLoaded, itemsTotal) => {
        if (this.disposed || sceneFinalized) return;
        const frac = itemsTotal > 0 ? itemsLoaded / itemsTotal : 1;
        const pct = 75 + Math.round(frac * 15);
        emitMonotonicProgress(pct, `Assembling room & furniture (${itemsLoaded}/${itemsTotal})...`);
      };
      rigManager.onLoad = () => {
        rigAssetsReady = true;
        tryFinalize();
      };

      const coreGltfLoader = createGltfLoader();
      coreGltfLoader.load(
        '/assets/mita_bedroom.glb',
        (gltf) => {
          if (this.disposed) return;
          void (async () => {
            emitMonotonicProgress(76, 'Building lighting & interactive book...');

        const roomRoot = gltf.scene;
        this.roomRoot = roomRoot;
        let doorTexture: THREE.Texture | null = null;
        const replacedSrcTextures = new Set<THREE.Texture>();
        const convertedMatCache = new Map<string, THREE.MeshLambertMaterial>();
        const oldMatsToDispose = new Set<THREE.Material>();
        const roomMeshes: THREE.Mesh[] = [];
        roomRoot.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            roomMeshes.push(obj as THREE.Mesh);
          }
        });

        const remapPool = createTextureRemapPool(2);
        this.activeRemapPool = remapPool;
        const pendingRemaps: Promise<void>[] = [];
        const lowResProxyBySrcUuid = new Map<string, THREE.Texture>();
        try {
          let heavyCanvasOpsSinceYield = 0;
          for (let mIdx = 0; mIdx < roomMeshes.length; mIdx++) {
            const mesh = roomMeshes[mIdx];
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
                const cachedLambert = convertedMatCache.get(oldMat.uuid);
                if (cachedLambert) {
                  litMats.push(cachedLambert);
                  normalMats.push(isShell ? this.normalMatFront : this.normalMatDouble);
                  continue;
                }

                const isWallpaperMat = mName === 'mat_67';
                const isCurtainMat = mName === 'mat_70';
                const isPinkObjectMat = BedroomSceneController.PINK_OBJECT_MATS.has(mName);
                let customMap: THREE.Texture | null = null;

                if (isWallpaperMat) {
                  if (oldMat.map) replacedSrcTextures.add(oldMat.map);
                  const wallAniso = Math.min(maxAniso, 8);
                  const lowResWall = this.buildDoodleWallTexture(wallAniso, 256);
                  customMap = lowResWall;
                  this.pendingHighResTextureTasks.push({
                    kind: 'doodle-wall-upgrade',
                    lowResTex: lowResWall,
                    anisotropy: wallAniso,
                  });
                  heavyCanvasOpsSinceYield += 1;
                } else if (isCurtainMat) {
                  customMap = this.buildContrastCurtainTexture(
                    oldMat.map ?? null,
                    Math.min(maxAniso, 8),
                    remapPool,
                    pendingRemaps,
                  );
                  if (oldMat.map) replacedSrcTextures.add(oldMat.map);
                } else if (isPinkObjectMat && oldMat.map) {
                  customMap = this.buildPinkObjectNaturalTexture(
                    oldMat.map,
                    mName,
                    Math.min(maxAniso, 8),
                    remapPool,
                    pendingRemaps,
                  );
                  if (customMap !== oldMat.map) {
                    replacedSrcTextures.add(oldMat.map);
                  }
                } else if (oldMat.map) {
                  const texAniso = Math.min(maxAniso, 8);
                  oldMat.map.anisotropy = texAniso;
                  if (mName === 'door' && !doorTexture) {
                    doorTexture = oldMat.map;
                  }
                  let lowResProxy = lowResProxyBySrcUuid.get(oldMat.map.uuid);
                  if (!lowResProxy) {
                    const { proxyTex, isProxy } = createLowResMipTextureProxy(oldMat.map, 128);
                    lowResProxy = proxyTex;
                    lowResProxyBySrcUuid.set(oldMat.map.uuid, lowResProxy);
                    if (isProxy) {
                      this.retainedHighResSourceTextures.add(oldMat.map);
                      this.pendingHighResTextureTasks.push({
                        kind: 'direct-swap',
                        lowResTex: proxyTex,
                        highResTex: oldMat.map,
                        anisotropy: texAniso,
                      });
                    }
                  }
                  if (lowResProxy !== oldMat.map) {
                    customMap = lowResProxy;
                  }
                }

                // Convert to pure matte diffuse MeshLambertMaterial:
                // 1) Eliminates all PBR specular light reflections on chairs, trolley & walls
                // 2) Drops the invalid uv1 lightmap binding (GLB TEXCOORD_1 stores [-1,1] smooth normals)
                const lambert = new THREE.MeshLambertMaterial({
                  name: oldMat.name,
                  color:
                    isWallpaperMat ||
                    isCurtainMat ||
                    (isPinkObjectMat && customMap)
                      ? new THREE.Color(0xffffff)
                      : oldMat.color
                        ? oldMat.color.clone()
                        : new THREE.Color(0xffffff),
                  map:
                    customMap
                      ? customMap
                      : (oldMat.map ?? null),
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

                if (mName === 'mat_125') {
                  lambert.emissive.copy(linearHex(0xffbe55));
                  lambert.emissiveIntensity = 0.2;
                } else if (mName.includes('hanging light')) {
                  lambert.emissive.copy(linearHex(0xffdcd8));
                  lambert.emissiveIntensity = 0.22;
                }

                convertedMatCache.set(oldMat.uuid, lambert);
                this.progressiveLambertMats.push(lambert);
                oldMatsToDispose.add(oldMat);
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

            if (mesh.name !== 'mesh_264') {
              this.meshEntries.push({
                mesh,
                isArray,
                litMats,
                normalMats,
              });
            }

            if (heavyCanvasOpsSinceYield >= 1) {
              heavyCanvasOpsSinceYield = 0;
              await yieldToMain();
              if (this.disposed) return;
            }
          }

          // Wait for all off-main-thread Web Worker texture remaps to finish in parallel before GPU warmup
          if (pendingRemaps.length > 0) {
            await Promise.all(pendingRemaps);
          }
        } finally {
          remapPool.dispose();
          if (this.activeRemapPool === remapPool) {
            this.activeRemapPool = null;
          }
        }
        if (this.disposed) return;
        oldMatsToDispose.forEach((mat) => mat.dispose());

        // Preserve exact original roomRoot alignment after stripping hidden meshes from mita_bedroom.glb
        roomRoot.position.set(0.011380113449488416, 2.0919715932253498, -0.0029819992794433148);
        this.scene.add(roomRoot);
        roomRoot.updateMatrixWorld(true);

        // Rearrange bedroom furniture into the new open studio-loft layout
        const layout = applyRoomLayout(roomRoot);
        await yieldToMain();
        if (this.disposed) return;
        for (let i = 0; i < layout.addedWallMeshes.length; i++) {
          const pm = layout.addedWallMeshes[i];
          const pmMat = pm.material as THREE.MeshLambertMaterial;
          if (pmMat && !this.progressiveLambertMats.includes(pmMat)) {
            this.progressiveLambertMats.push(pmMat);
          }
          this.meshEntries.push({
            mesh: pm,
            isArray: false,
            litMats: [pm.material as THREE.Material],
            normalMats: [this.normalMatFront],
          });
        }

        // Compute exact world floor height from visible room meshes, skipping upper meshes via local boundingBox culling
        let exactFloorY = Infinity;
        const vertTmp = new THREE.Vector3();
        const meshWorldBox = new THREE.Box3();
        roomRoot.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (!m.isMesh || !m.visible || !m.geometry?.attributes?.position) return;
          if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
          if (m.geometry.boundingBox) {
            meshWorldBox.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld);
            if (meshWorldBox.min.y >= exactFloorY) return;
          }
          const posAttr = m.geometry.attributes.position as THREE.BufferAttribute;
          for (let i = 0; i < posAttr.count; i++) {
            vertTmp.fromBufferAttribute(posAttr, i).applyMatrix4(m.matrixWorld);
            if (vertTmp.y < exactFloorY) exactFloorY = vertTmp.y;
          }
        });
        if (!Number.isFinite(exactFloorY)) exactFloorY = 0;

        // Place floating dust motes inside the actual room volume above the floor
        this.dustMotes.position.y = exactFloorY;

        // Build 3D exterior window scenery backdrop (after exactFloorY so exterior planes never affect room floor height)
        const windowPlaneMesh = (roomRoot.getObjectByName('mesh_264') as THREE.Mesh) ?? null;
        this.windowParallax = createWindowParallaxView(
          roomRoot,
          windowPlaneMesh,
          maxAniso,
          () => {
            this.markSceneDirty();
          },
          rigManager,
        );
        this.normalPassHidden.push(this.windowParallax.group);
        if (windowPlaneMesh) this.normalPassHidden.push(windowPlaneMesh);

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

        // Prune permanently hidden GLB leaf meshes and release unused geometries, materials, and source textures
        const removedHiddenMeshes: THREE.Mesh[] = [];
        roomRoot.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (m.isMesh && !m.visible && m.children.length === 0) {
            removedHiddenMeshes.push(m);
          }
        });
        for (let i = 0; i < removedHiddenMeshes.length; i++) {
          removedHiddenMeshes[i].parent?.remove(removedHiddenMeshes[i]);
        }
        this.meshEntries = this.meshEntries.filter((e) => e.mesh.visible);

        const activeGeos = new Set<THREE.BufferGeometry>();
        const activeMats = new Set<THREE.Material>();
        const activeTexs = new Set<THREE.Texture>();
        if (doorTexture) activeTexs.add(doorTexture);
        this.retainedHighResSourceTextures.forEach((tex) => activeTexs.add(tex));

        const collectMaterialTextures = (mat: THREE.Material) => {
          activeMats.add(mat);
          const m = mat as THREE.MeshLambertMaterial;
          if (m.map) activeTexs.add(m.map);
          if (m.alphaMap) activeTexs.add(m.alphaMap);
          if (m.emissiveMap) activeTexs.add(m.emissiveMap);
        };

        roomRoot.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (!m.isMesh) return;
          if (m.geometry) activeGeos.add(m.geometry);
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (let i = 0; i < mats.length; i++) {
            if (mats[i]) collectMaterialTextures(mats[i]);
          }
        });

        for (let i = 0; i < removedHiddenMeshes.length; i++) {
          const m = removedHiddenMeshes[i];
          if (m.geometry && !activeGeos.has(m.geometry)) {
            m.geometry.dispose();
          }
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (let j = 0; j < mats.length; j++) {
            const mat = mats[j];
            if (!mat) continue;
            const lm = mat as THREE.MeshLambertMaterial;
            if (lm.map && !activeTexs.has(lm.map)) lm.map.dispose();
            if (lm.alphaMap && !activeTexs.has(lm.alphaMap)) lm.alphaMap.dispose();
            if (lm.emissiveMap && !activeTexs.has(lm.emissiveMap)) lm.emissiveMap.dispose();
            if (!activeMats.has(mat)) mat.dispose();
          }
        }
        replacedSrcTextures.forEach((tex) => {
          if (!activeTexs.has(tex)) tex.dispose();
        });

        await yieldToMain();
        if (this.disposed) return;

        // Exact tabletop center, footprint & height (pre-measured from removed plain floor table mesh_274)
        const tableObj = roomRoot.getObjectByName('mesh_274') as THREE.Mesh | undefined;
        let tx = 1.191177938912238;
        let ty = 2.463809878886334;
        let tz = 0.5573832120488608;
        let tableWidthX = 0.6450291334610915;
        let tableDepthZ = 0.7740566399209853;
        if (tableObj?.geometry?.attributes?.position) {
          const posAttr = tableObj.geometry.attributes.position as THREE.BufferAttribute;
          const v = new THREE.Vector3();
          let maxY = -Infinity;
          for (let i = 0; i < posAttr.count; i++) {
            v.fromBufferAttribute(posAttr, i).applyMatrix4(tableObj.matrixWorld);
            if (v.y > maxY) maxY = v.y;
          }
          let sumX = 0;
          let sumZ = 0;
          let topMinX = Infinity;
          let topMaxX = -Infinity;
          let topMinZ = Infinity;
          let topMaxZ = -Infinity;
          let topCount = 0;
          for (let i = 0; i < posAttr.count; i++) {
            v.fromBufferAttribute(posAttr, i).applyMatrix4(tableObj.matrixWorld);
            if (v.y >= maxY - 0.015) {
              sumX += v.x;
              sumZ += v.z;
              if (v.x < topMinX) topMinX = v.x;
              if (v.x > topMaxX) topMaxX = v.x;
              if (v.z < topMinZ) topMinZ = v.z;
              if (v.z > topMaxZ) topMaxZ = v.z;
              topCount++;
            }
          }
          if (topCount > 0) {
            tx = sumX / topCount;
            ty = maxY;
            tz = sumZ / topCount;
            tableWidthX = Math.max(0.54, topMaxX - topMinX);
            tableDepthZ = Math.max(0.54, topMaxZ - topMinZ);
          }

          // Hide plain wooden floor table and prune it from the cel-outline pass
          tableObj.visible = false;
          this.meshEntries = this.meshEntries.filter((e) => e.mesh !== tableObj);
        }
        const tablePos = new THREE.Vector3(tx, ty, tz);

        // Hide the old circular floor mat (mesh_286) — replaced by the kotatsu's real square floor mat
        const oldCircularMat = roomRoot.getObjectByName('mesh_286') as THREE.Mesh | undefined;
        if (oldCircularMat) {
          oldCircularMat.visible = false;
          this.meshEntries = this.meshEntries.filter((e) => e.mesh !== oldCircularMat);
        }

        // Compute exact top surface Y of the wooden floorboards (mesh_204) so the square kotatsu mat
        // rests cleanly on top of the floor with zero clipping or Z-fighting.
        let kotatsuFloorY = exactFloorY + 0.008;
        const floorPlanksObj = roomRoot.getObjectByName('mesh_204') as THREE.Mesh | undefined;
        if (floorPlanksObj?.geometry?.attributes?.position) {
          const floorPosAttr = floorPlanksObj.geometry.attributes.position as THREE.BufferAttribute;
          const fv = new THREE.Vector3();
          let floorMaxY = -Infinity;
          for (let i = 0; i < floorPosAttr.count; i++) {
            fv.fromBufferAttribute(floorPosAttr, i).applyMatrix4(floorPlanksObj.matrixWorld);
            if (fv.y > floorMaxY) floorMaxY = fv.y;
          }
          if (Number.isFinite(floorMaxY)) {
            kotatsuFloorY = floorMaxY;
          }
        }

        // Hold a sentinel item in rigManager across async yields so onLoad waits until all Stage 1 rigs register
        rigManager.itemStart('stage1_rigs');

        // Build Cozy Kotatsu centerpiece including teacup + steam wisps before initial reveal
        this.kotatsuRig = createCozyKotatsuRig({
          scene: this.scene,
          bounds: {
            centerX: tx,
            topY: ty,
            centerZ: tz,
            widthX: tableWidthX,
            depthZ: tableDepthZ,
            floorY: kotatsuFloorY,
          },
          maxAniso,
          normalMatFront: this.normalMatFront,
          normalMatDouble: this.normalMatDouble,
          meshEntries: this.meshEntries,
          onAssetLoaded: this.handleStaticPropAssetLoaded,
          loadingManager: rigManager,
          deferTeacup: false,
        });

        this.pianoRig = createPianoRig({
          roomRoot,
          floorY: kotatsuFloorY - roomRoot.position.y,
          maxAniso,
          normalMatDouble: this.normalMatDouble,
          meshEntries: this.meshEntries,
          onAssetLoaded: this.handleStaticPropAssetLoaded,
          loadingManager: rigManager,
        });

        await yieldToMain();
        if (this.disposed) return;

        // Mount corner furniture & entryway slippers immediately in Stage 1
        this.cornerPropsRig = createCornerPropsRig({
          roomRoot,
          floorY: kotatsuFloorY - roomRoot.position.y,
          maxAniso,
          normalMatFront: this.normalMatFront,
          normalMatDouble: this.normalMatDouble,
          meshEntries: this.meshEntries,
          onAssetLoaded: this.handleStaticPropAssetLoaded,
          loadingManager: rigManager,
          deferSlippers: false,
        });

        this.medicalShelfRig = createMedicalShelfRig({
          roomRoot,
          maxAniso,
          normalMatFront: this.normalMatFront,
          normalMatDouble: this.normalMatDouble,
          meshEntries: this.meshEntries,
          onAssetLoaded: this.handleStaticPropAssetLoaded,
          loadingManager: rigManager,
        });

        await yieldToMain();
        if (this.disposed) return;

        this.wallFramesRig = createWallFramesRig({
          roomRoot,
          maxAniso,
          normalMatFront: this.normalMatFront,
          meshEntries: this.meshEntries,
          loadingManager: rigManager,
          onAssetLoaded: this.handleStaticPropAssetLoaded,
        });
        const wallFramesGlass = roomRoot.getObjectByName('wall_frames_glass_merged');
        if (wallFramesGlass) this.normalPassHidden.push(wallFramesGlass);

        const stage1PropsLoader = createGltfLoader(rigManager);
        stage1PropsLoader.load(
          '/assets/aircon.glb',
          (airconGltf) => {
            if (this.disposed) return;
            const airconRoot = airconGltf.scene;
            const airconScale = 1.05;
            airconRoot.scale.setScalar(airconScale);
            airconRoot.rotation.y = -Math.PI / 2;
            airconRoot.position.set(2.6435 - 0.13625 * airconScale, 2.34, 0.0);

            const airconGroup = new THREE.Group();
            airconGroup.name = 'aircon_merged_group';
            airconRoot.updateMatrixWorld(true);

            const airconMatCache = new Map<string, THREE.MeshLambertMaterial>();
            const airconMergeBuckets = new Map<THREE.MeshLambertMaterial, THREE.BufferGeometry[]>();
            const airconDisposedMats = new Set<THREE.Material>();

            airconRoot.traverse((obj) => {
              const m = obj as THREE.Mesh;
              if (!m.isMesh || !m.geometry) return;
              const rawMats = Array.isArray(m.material) ? m.material : [m.material];
              const isArr = Array.isArray(m.material);

              if (!isArr) {
                const oldMat = rawMats[0] as THREE.MeshStandardMaterial | undefined;
                const key = oldMat ? oldMat.uuid : 'default';
                let lambert = airconMatCache.get(key);
                if (!lambert) {
                  lambert = new THREE.MeshLambertMaterial({
                    name: oldMat?.name ? `aircon_${oldMat.name}` : 'aircon_mat',
                    color: oldMat?.color ? oldMat.color.clone() : linearHex(0xe8e6df),
                    side: THREE.DoubleSide,
                  });
                  airconMatCache.set(key, lambert);
                }
                if (oldMat) airconDisposedMats.add(oldMat);

                const baked = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
                if (!baked.getAttribute('normal')) baked.computeVertexNormals();
                for (const attrName of Object.keys(baked.attributes)) {
                  if (attrName !== 'position' && attrName !== 'normal') {
                    baked.deleteAttribute(attrName);
                  }
                }
                baked.applyMatrix4(m.matrixWorld);
                let bucket = airconMergeBuckets.get(lambert);
                if (!bucket) {
                  bucket = [];
                  airconMergeBuckets.set(lambert, bucket);
                }
                bucket.push(baked);
                m.geometry.dispose();
                return;
              }

              const litMats: THREE.Material[] = [];
              const normalMats: THREE.Material[] = [];
              for (let i = 0; i < rawMats.length; i++) {
                const oldMat = rawMats[i] as THREE.MeshStandardMaterial;
                let lambert = oldMat ? airconMatCache.get(oldMat.uuid) : undefined;
                if (!lambert) {
                  lambert = new THREE.MeshLambertMaterial({
                    name: oldMat?.name ? `aircon_${oldMat.name}` : 'aircon_mat',
                    color: oldMat?.color ? oldMat.color.clone() : linearHex(0xe8e6df),
                    side: THREE.DoubleSide,
                  });
                  if (oldMat) airconMatCache.set(oldMat.uuid, lambert);
                }
                if (oldMat) airconDisposedMats.add(oldMat);
                litMats.push(lambert);
                normalMats.push(this.normalMatDouble);
              }
              m.material = litMats;
              m.castShadow = false;
              m.receiveShadow = true;
              airconGroup.add(m);
              this.meshEntries.push({
                mesh: m,
                isArray: true,
                litMats,
                normalMats,
              });
            });

            airconDisposedMats.forEach((mat) => mat.dispose());

            let airconBatchIdx = 0;
            for (const [lambert, geos] of airconMergeBuckets.entries()) {
              const mergedGeo = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
              if (geos.length > 1) {
                for (let i = 0; i < geos.length; i++) geos[i].dispose();
              }
              if (!mergedGeo) continue;
              mergedGeo.computeBoundingSphere();
              const batchMesh = new THREE.Mesh(mergedGeo, lambert);
              batchMesh.name = `aircon_batch_${airconBatchIdx++}`;
              batchMesh.castShadow = false;
              batchMesh.receiveShadow = true;
              airconGroup.add(batchMesh);
              this.meshEntries.push({
                mesh: batchMesh,
                isArray: false,
                litMats: [lambert],
                normalMats: [this.normalMatDouble],
              });
            }

            roomRoot.add(airconGroup);
            airconGroup.updateMatrixWorld(true);
            airconGroup.traverse((obj) => {
              obj.matrixAutoUpdate = false;
            });
            this.handleStaticPropAssetLoaded();
          },
          undefined,
          (err) => {
            console.error('Air conditioner GLB load error:', err);
          },
        );

        stage1PropsLoader.load(
          '/assets/raiden_shogun_statue.glb',
          (statueGltf) => {
            if (this.disposed) return;
            const statueRoot = statueGltf.scene;
            const statueScale = 0.082;
            statueRoot.scale.setScalar(statueScale);
            // Raw minY of statue is 0.037; place base flush with windowsill floor Y = 0.657 at X = -2.49, Z = 0.06
            statueRoot.position.set(-2.49, 0.657 - 0.037 * statueScale, 0.06);
            statueRoot.rotation.y = Math.PI / 2;

            const statueMatCache = new Map<string, THREE.MeshLambertMaterial>();
            statueRoot.traverse((obj) => {
              const m = obj as THREE.Mesh;
              if (!m.isMesh) return;
              const rawMats = Array.isArray(m.material) ? m.material : [m.material];
              const isArr = Array.isArray(m.material);
              const litMats: THREE.Material[] = [];
              const normalMats: THREE.Material[] = [];

              for (let i = 0; i < rawMats.length; i++) {
                const oldMat = rawMats[i] as THREE.MeshStandardMaterial & {
                  map?: THREE.Texture | null;
                };
                let lambert = oldMat ? statueMatCache.get(oldMat.uuid) : undefined;
                if (!lambert) {
                  if (oldMat?.map) {
                    oldMat.map.colorSpace = THREE.SRGBColorSpace;
                    oldMat.map.anisotropy = Math.min(maxAniso, 16);
                  }
                  lambert = new THREE.MeshLambertMaterial({
                    name: oldMat?.name || 'raiden_statue_mat',
                    map: oldMat?.map || null,
                    color: linearHex(0xfff8fc),
                    side: THREE.DoubleSide,
                  });
                  if (oldMat) statueMatCache.set(oldMat.uuid, lambert);
                }
                litMats.push(lambert);
                normalMats.push(this.normalMatDouble);
              }

              m.material = isArr ? litMats : litMats[0];
              m.castShadow = true;
              m.receiveShadow = true;
              this.meshEntries.push({
                mesh: m,
                isArray: isArr,
                litMats,
                normalMats,
              });
              this.statueMeshes.push(m);
            });

            roomRoot.add(statueRoot);
            statueRoot.updateMatrixWorld(true);
            this.statueHitBox = new THREE.Box3().setFromObject(statueRoot).expandByScalar(0.035);
            statueRoot.traverse((obj) => {
              obj.matrixAutoUpdate = false;
            });
            this.handleStaticPropAssetLoaded();
          },
          undefined,
          (err) => {
            console.error('Raiden Shogun statue GLB load error:', err);
          },
        );

        stage1PropsLoader.load(
          '/assets/speaker.glb',
          (speakerGltf) => {
            if (this.disposed) return;
            const spRoot = speakerGltf.scene;
            const speakerScale = 0.44;
            const translatedPosAttrs = new Set<THREE.BufferAttribute>();
            spRoot.traverse((obj) => {
              const m = obj as THREE.Mesh;
              if (m.isMesh && m.geometry) {
                const posAttr = m.geometry.getAttribute('position') as
                  | THREE.BufferAttribute
                  | undefined;
                if (posAttr && !translatedPosAttrs.has(posAttr)) {
                  translatedPosAttrs.add(posAttr);
                  m.geometry.translate(-0.074, 0, 0.074);
                  m.geometry.computeBoundingBox();
                  m.geometry.computeBoundingSphere();
                }
              }
            });

            spRoot.name = 'desk_speaker_small';
            spRoot.scale.setScalar(speakerScale);
            spRoot.position.set(-1.36, 0.683, -2.08);
            spRoot.rotation.y = 0.28;
            spRoot.updateMatrixWorld(true);

            const speakerGroup = new THREE.Group();
            speakerGroup.name = 'desk_speaker_small';
            const speakerMatCache = new Map<string, THREE.MeshLambertMaterial>();
            const speakerMergeBuckets = new Map<THREE.MeshLambertMaterial, THREE.BufferGeometry[]>();
            const speakerDisposedMats = new Set<THREE.Material>();

            const getSpeakerLambert = (oldMat: THREE.MeshStandardMaterial | undefined, idx: number) => {
              const matName = (oldMat?.name || '').toLowerCase();
              const key = matName.includes('metal') ? 'metal' : 'body';
              let lambert = speakerMatCache.get(key);
              if (!lambert) {
                const col = key === 'metal' ? linearHex(0x88929e) : linearHex(0x282a30);
                lambert = new THREE.MeshLambertMaterial({
                  name: `speaker_${oldMat?.name || idx}`,
                  color: col,
                  side: THREE.DoubleSide,
                });
                speakerMatCache.set(key, lambert);
              }
              return lambert;
            };

            const speakerMultiMatMeshes: THREE.Mesh[] = [];
            spRoot.traverse((obj) => {
              const m = obj as THREE.Mesh;
              if (!m.isMesh || !m.geometry) return;
              const rawMats = Array.isArray(m.material) ? m.material : [m.material];
              const isArr = Array.isArray(m.material);

              if (!isArr) {
                const oldMat = rawMats[0] as THREE.MeshStandardMaterial | undefined;
                if (oldMat) speakerDisposedMats.add(oldMat);
                const lambert = getSpeakerLambert(oldMat, 0);
                const baked = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
                baked.applyMatrix4(m.matrixWorld);
                for (const attrName of Object.keys(baked.attributes)) {
                  if (attrName !== 'position' && attrName !== 'normal') {
                    baked.deleteAttribute(attrName);
                  }
                }
                if (!baked.attributes.normal) baked.computeVertexNormals();
                let bucket = speakerMergeBuckets.get(lambert);
                if (!bucket) {
                  bucket = [];
                  speakerMergeBuckets.set(lambert, bucket);
                }
                bucket.push(baked);
                m.geometry.dispose();
                return;
              }

              speakerMultiMatMeshes.push(m);
            });

            for (let mi = 0; mi < speakerMultiMatMeshes.length; mi++) {
              const m = speakerMultiMatMeshes[mi];
              const rawMats = m.material as THREE.Material[];
              const litMats: THREE.Material[] = [];
              const normalMats: THREE.Material[] = [];
              for (let i = 0; i < rawMats.length; i++) {
                const oldMat = rawMats[i] as THREE.MeshStandardMaterial;
                if (oldMat) speakerDisposedMats.add(oldMat);
                litMats.push(getSpeakerLambert(oldMat, i));
                normalMats.push(this.normalMatDouble);
              }
              m.geometry.applyMatrix4(m.matrixWorld);
              m.position.set(0, 0, 0);
              m.rotation.set(0, 0, 0);
              m.scale.set(1, 1, 1);
              m.material = litMats;
              m.castShadow = false;
              m.receiveShadow = true;
              speakerGroup.add(m);
              this.meshEntries.push({
                mesh: m,
                isArray: true,
                litMats,
                normalMats,
              });
            }

            speakerDisposedMats.forEach((mat) => mat.dispose());

            let speakerBatchIdx = 0;
            for (const [lambert, geos] of speakerMergeBuckets.entries()) {
              const mergedGeo = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
              if (geos.length > 1) {
                for (let i = 0; i < geos.length; i++) geos[i].dispose();
              }
              if (!mergedGeo) continue;
              mergedGeo.computeBoundingSphere();
              const batchMesh = new THREE.Mesh(mergedGeo, lambert);
              batchMesh.name = `desk_speaker_batch_${speakerBatchIdx++}`;
              batchMesh.castShadow = false;
              batchMesh.receiveShadow = true;
              speakerGroup.add(batchMesh);
              this.meshEntries.push({
                mesh: batchMesh,
                isArray: false,
                litMats: [lambert],
                normalMats: [this.normalMatDouble],
              });
            }

            roomRoot.add(speakerGroup);
            speakerGroup.updateMatrixWorld(true);
            const speakerWorldPos = new THREE.Vector3(0, 0.06, 0)
              .applyMatrix4(spRoot.matrixWorld)
              .applyMatrix4(roomRoot.matrixWorld);
            speakerSpatialAudio.setSpeakerWorldPosition(speakerWorldPos, 0.28);
            speakerGroup.traverse((obj) => {
              obj.matrixAutoUpdate = false;
            });
            this.handleStaticPropAssetLoaded();
          },
          undefined,
          (err) => {
            console.error('Desktop speaker GLB load error:', err);
          },
        );

        // Yield to the main thread before building interactive diary & desktop OS textures so startup TBT stays low
        await yieldToMain();
        if (this.disposed) return;

        // Configure camera focus targets around tabletop book (desktop baselines)
        this.defaultCamTarget.set(tx + 0.012, ty + 0.02, tz);
        this.defaultCamPos.set(tx + 0.012, ty + 0.48, tz + 0.5);
        this.bookOpenCamTarget.set(tx - 0.065, ty + 0.014, tz);
        this.bookOpenCamPos.set(tx - 0.065, ty + 0.228, tz + 0.008);

        const initialPose = this.getAdaptedPose('default');
        this.baseCamPos.copy(initialPose.pos);
        this.baseCamTarget.copy(initialPose.target);
        this.camera.position.copy(initialPose.pos);
        this.camera.lookAt(initialPose.target);

        // Build core interactive subsystems
        this.bookRig = createHardcoverBookRig({
          scene: this.scene,
          camera: this.camera,
          domElement: this.renderer.domElement,
          tablePos,
          maxAniso,
          normalMatFront: this.normalMatFront,
          meshEntries: this.meshEntries,
          isMobileViewport: () => isMobileCameraViewport(this.viewportW, this.viewportH),
          shouldPauseWarmup: this.isNavTransitionActive,
          getViewportSize: () => this.canvasRect,
          onTextureReady: (tex) => {
            if (!this.disposed && !this.isSoftwareGl && typeof this.renderer.initTexture === 'function') {
              try {
                this.renderer.initTexture(tex);
              } catch {
                // Ignore incomplete textures
              }
            }
            if (!this.disposed && this.sceneLoaded) {
              this.markSceneDirty();
            }
          },
          onZoomOpen: () => {
            this.camMode = 'bookOpen';
            this.callbacks.onSectionChange('about');
            const pose = this.getAdaptedPose('bookOpen');
            this.startCameraFly(pose.pos, pose.target, ABOUT_CAMERA_OPEN_DUR_SEC);
            this.syncAboutHudReady();
          },
          onZoomClosed: () => {
            this.camMode = 'default';
            this.callbacks.onSectionChange(null);
            const pose = this.getAdaptedPose('default');
            this.startCameraFly(pose.pos, pose.target, ABOUT_CAMERA_CLOSE_DUR_SEC);
            this.syncAboutHudReady();
          },
          onPageChange: (pageState) => {
            this.callbacks.onBookPageChange?.(pageState);
          },
          onSelectCertificate: (cert, allCerts) => {
            this.callbacks.onSelectCertificate(cert, allCerts);
          },
        });

        await yieldToMain();
        if (this.disposed) return;

        this.monitorOS = createMonitorOS({
          roomRoot,
          camera: this.camera,
          domElement: this.renderer.domElement,
          maxAniso,
          monitorTransform: layout.monitorTransform,
          normalMatFront: this.normalMatFront,
          meshEntries: this.meshEntries,
          shouldPauseWarmup: this.isNavTransitionActive,
          getViewportSize: () => this.canvasRect,
          onOpenApp: (appId) => {
            this.monitorOS?.clearHover();
            if (this.camMode !== 'works') {
              if (this.isExploreMode()) this.setExploreMode(false, true);
              this.setPhoneContactsOpen(false);
              this.focusWorksDesktop();
            }
            this.callbacks.onOpenDesktopApp(appId);
          },
          onPowerChange: (state, bootStartedAtMs) => {
            this.markSceneDirty(true);
            this.callbacks.onMonitorPowerChange?.(state, bootStartedAtMs);
          },
        });

        this.exploreCtrlOptions = {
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
          onAvatarReady: (avatarGroup, markRenderReady) =>
            this.warmUpAvatarShaders(avatarGroup, markRenderReady),
          onPointerLockChange: this.callbacks.onPointerLockChange,
        };

        this.planarMirrors = createPlanarMirrors({
          roomRoot,
          renderer: this.renderer,
          rtWidth: this.postProcess.colorRT.width,
          rtHeight: this.postProcess.colorRT.height,
          isSoftwareGl: this.isSoftwareGl,
          vanityMirrorTransform: layout.vanityMirrorTransform,
        });

        rigsConstructed = true;
        rigManager.itemEnd('stage1_rigs');
        tryFinalize();

        // Safety guard: if an optional Stage 1 rig stalls, still reveal cleanly
        this.loadFinishTimerId = window.setTimeout(() => {
          void finalizeLoadedScene();
        }, 8000);
          })();
      },
      undefined,
      (err) => {
        console.error('Bedroom GLTF load error:', err);
        void finalizeLoadedScene();
      },
    );
    })();
  }

  // Strictly the visible bedroom materials that have pink textures (floor mat_143, wood, trim & white cabinets are excluded)
  private static readonly PINK_OBJECT_MATS = new Set<string>([
    'mat_68',        // Sofa armchair near bed
    'mat_72',        // Striped bed rug
    'mat_75',        // Circular / oval floor desk mat
    'mat_77',        // Vanity stool
    'mat_148',       // PC desk floor mat
    'mat_152',       // Trash can near wardrobe
    'mat_155',       // PC desk (pink frame/accents)
    'mat_160',       // Swivel PC chair
    'mat_162',       // Vanity desk & mirror (pink frame/accents)
    'mat_165',       // Cubby storage boxes
    'book 4',        // Cubby shelf books
    'pc stuff',      // PC monitor, keyboard, mouse, PC tower & router
    'lamp',          // Articulated PC desk lamp
    'mat_167',       // Vanity desk lamp
    'hanging light', // Ceiling pendant lights
  ]);

  private pinkTexCache = new Map<string, THREE.Texture>();
  private progressiveLambertMats: THREE.MeshLambertMaterial[] = [];
  private pendingHighResTextureTasks: PendingHighResTextureTask[] = [];
  private retainedHighResSourceTextures = new Set<THREE.Texture>();
  private progressiveHighResTextures: THREE.Texture[] = [];
  private highResUpgradeStarted = false;

  private buildPinkObjectNaturalTexture(
    srcTex: THREE.Texture,
    mName: string,
    anisotropy: number,
    remapPool: TextureRemapPool,
    pendingRemaps: Promise<void>[],
  ): THREE.Texture {
    const cacheKey = `${mName}_${srcTex.uuid}`;
    const cached = this.pinkTexCache.get(cacheKey);
    if (cached) return cached;

    const srcImg = srcTex.image as
      | (HTMLImageElement | HTMLCanvasElement | ImageBitmap)
      | undefined;
    if (!srcImg || !('width' in srcImg) || srcImg.width <= 0 || srcImg.height <= 0) {
      srcTex.anisotropy = anisotropy;
      return srcTex;
    }

    const fullW = srcImg.width;
    const fullH = srcImg.height;
    // Stage 1 loads a low-resolution mipmap (<=128px, 16x-64x fewer pixels) for fast initial reveal,
    // then swaps in the full-resolution remapped texture once the scene is fully revealed.
    const mip = computeLowResMipDimensions(fullW, fullH, 128);
    const w = mip.width;
    const h = mip.height;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      srcTex.anisotropy = anisotropy;
      return srcTex;
    }

    ctx.drawImage(srcImg as CanvasImageSource, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = srcTex.wrapS;
    tex.wrapT = srcTex.wrapT;
    tex.flipY = srcTex.flipY;
    if (mip.isDownsampled) {
      tex.generateMipmaps = false;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = 1;
    } else {
      tex.anisotropy = anisotropy;
    }
    tex.needsUpdate = true;

    const jobPromise = remapPool
      .remap({
        kind: 'pink',
        pixels: imgData.data,
        width: w,
        height: h,
        materialName: mName,
      })
      .then((remapped) => {
        if (this.disposed) return;
        ctx.putImageData(new ImageData(remapped, w, h), 0, 0);
        tex.needsUpdate = true;
      });
    pendingRemaps.push(jobPromise);

    if (mip.isDownsampled) {
      this.retainedHighResSourceTextures.add(srcTex);
      this.pendingHighResTextureTasks.push({
        kind: 'remap-upgrade',
        lowResTex: tex,
        srcTex,
        srcImg,
        fullW,
        fullH,
        remapKind: 'pink',
        materialName: mName,
        anisotropy,
        cacheKey,
      });
    }

    this.pinkTexCache.set(cacheKey, tex);
    return tex;
  }

  private buildContrastCurtainTexture(
    srcTex: THREE.Texture | null,
    anisotropy: number,
    remapPool: TextureRemapPool,
    pendingRemaps: Promise<void>[],
  ): THREE.CanvasTexture {
    const srcImg = srcTex?.image as
      | (HTMLImageElement | HTMLCanvasElement | ImageBitmap)
      | undefined;
    const fullW = srcImg && 'width' in srcImg && srcImg.width > 0 ? srcImg.width : 256;
    const fullH = srcImg && 'height' in srcImg && srcImg.height > 0 ? srcImg.height : 256;
    const mip = computeLowResMipDimensions(fullW, fullH, 128);
    const w = mip.width;
    const h = mip.height;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = srcTex ? srcTex.wrapS : THREE.RepeatWrapping;
    tex.wrapT = srcTex ? srcTex.wrapT : THREE.RepeatWrapping;
    tex.flipY = srcTex ? srcTex.flipY : false;
    if (mip.isDownsampled && srcImg) {
      tex.generateMipmaps = false;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = 1;
    } else {
      tex.anisotropy = anisotropy;
    }
    tex.needsUpdate = true;

    if (ctx) {
      if (srcImg) {
        ctx.drawImage(srcImg as CanvasImageSource, 0, 0, w, h);
        const imgData = ctx.getImageData(0, 0, w, h);
        const jobPromise = remapPool
          .remap({
            kind: 'curtain',
            pixels: imgData.data,
            width: w,
            height: h,
            materialName: 'mat_70',
          })
          .then((remapped) => {
            if (this.disposed) return;
            ctx.putImageData(new ImageData(remapped, w, h), 0, 0);
            tex.needsUpdate = true;
          });
        pendingRemaps.push(jobPromise);

        if (mip.isDownsampled && srcTex) {
          this.retainedHighResSourceTextures.add(srcTex);
          this.pendingHighResTextureTasks.push({
            kind: 'remap-upgrade',
            lowResTex: tex,
            srcTex,
            srcImg,
            fullW,
            fullH,
            remapKind: 'curtain',
            materialName: 'mat_70',
            anisotropy,
          });
        }
      } else {
        ctx.fillStyle = '#56527e';
        ctx.fillRect(0, 0, w, h);
      }
    }

    return tex;
  }

  private buildDoodleWallTexture(anisotropy: number, targetSize = 1024): THREE.CanvasTexture {
    const size = 1024;
    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d');

    if (ctx) {
      if (targetSize !== size) {
        ctx.scale(targetSize / size, targetSize / size);
      }
      // Balanced soft whitish-purple wall base (not too dark, not glaringly bright)
      ctx.fillStyle = '#ede5fa';
      ctx.fillRect(0, 0, size, size);

      // Seamless 3x3 wrap helper so any doodle near an edge tiles continuously across UVs
      const drawTiled = (
        cx: number,
        cy: number,
        rot: number,
        scale: number,
        fn: (c: CanvasRenderingContext2D) => void,
      ) => {
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            const x = cx + dx * size;
            const y = cy + dy * size;
            if (x < -140 || x > size + 140 || y < -140 || y > size + 140) continue;
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(rot);
            ctx.scale(scale, scale);
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            fn(ctx);
            ctx.restore();
          }
        }
      };

      const ink = 'rgba(66, 48, 110, 0.82)';
      const slate = 'rgba(84, 106, 178, 0.84)';
      const teal = 'rgba(46, 166, 162, 0.88)';
      const amber = 'rgba(240, 166, 72, 0.92)';
      const offWhite = 'rgba(248, 245, 255, 0.94)';

      // 1. Retro Gamepad Controller Doodle
      const drawGamepad = (c: CanvasRenderingContext2D) => {
        c.fillStyle = offWhite;
        c.strokeStyle = ink;
        c.lineWidth = 3.2;
        c.beginPath();
        c.roundRect(-24, -14, 48, 28, 11);
        c.fill();
        c.stroke();
        // D-pad
        c.beginPath();
        c.moveTo(-15, 0);
        c.lineTo(-7, 0);
        c.moveTo(-11, -4);
        c.lineTo(-11, 4);
        c.stroke();
        // A/B buttons
        c.fillStyle = teal;
        c.beginPath();
        c.arc(10, 2, 2.8, 0, Math.PI * 2);
        c.arc(16, -3, 2.8, 0, Math.PI * 2);
        c.fill();
      };

      // 2. Isometric 3D Wireframe Cube Doodle
      const drawWireCube = (c: CanvasRenderingContext2D) => {
        c.strokeStyle = ink;
        c.lineWidth = 3;
        const r = 20;
        const pts: Array<[number, number]> = [];
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3 - Math.PI / 6;
          pts.push([Math.cos(a) * r, Math.sin(a) * r]);
        }
        // Top diamond face fill
        c.fillStyle = offWhite;
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(pts[4][0], pts[4][1]);
        c.lineTo(pts[5][0], pts[5][1]);
        c.lineTo(pts[0][0], pts[0][1]);
        c.closePath();
        c.fill();
        // Outer hexagon
        c.beginPath();
        for (let i = 0; i < 6; i++) {
          if (i === 0) c.moveTo(pts[i][0], pts[i][1]);
          else c.lineTo(pts[i][0], pts[i][1]);
        }
        c.closePath();
        // Inner Y-edges
        c.moveTo(0, 0);
        c.lineTo(pts[0][0], pts[0][1]);
        c.moveTo(0, 0);
        c.lineTo(pts[2][0], pts[2][1]);
        c.moveTo(0, 0);
        c.lineTo(pts[4][0], pts[4][1]);
        c.stroke();
      };

      // 3. Saturn / Ringed Planet Doodle
      const drawPlanet = (c: CanvasRenderingContext2D) => {
        c.fillStyle = amber;
        c.strokeStyle = ink;
        c.lineWidth = 3;
        c.beginPath();
        c.arc(0, 0, 13, 0, Math.PI * 2);
        c.fill();
        c.stroke();
        // Orbit ring
        c.beginPath();
        c.ellipse(0, 0, 26, 7.5, -0.35, -0.2, Math.PI + 0.2, false);
        c.stroke();
      };

      // 4. Lightning Bolt Doodle
      const drawBolt = (c: CanvasRenderingContext2D) => {
        c.fillStyle = amber;
        c.strokeStyle = ink;
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(4, -22);
        c.lineTo(-12, 2);
        c.lineTo(-1, 2);
        c.lineTo(-6, 22);
        c.lineTo(13, -4);
        c.lineTo(1, -4);
        c.closePath();
        c.fill();
        c.stroke();
      };

      // 5. Paper Airplane Doodle
      const drawPaperPlane = (c: CanvasRenderingContext2D) => {
        c.fillStyle = offWhite;
        c.strokeStyle = ink;
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(22, -14);
        c.lineTo(-20, -2);
        c.lineTo(-6, 4);
        c.lineTo(-2, 17);
        c.lineTo(5, 7);
        c.lineTo(14, 13);
        c.closePath();
        c.fill();
        c.stroke();
        c.beginPath();
        c.moveTo(22, -14);
        c.lineTo(-6, 4);
        c.moveTo(22, -14);
        c.lineTo(5, 7);
        c.stroke();
      };

      // 6. Arcade Ghost Doodle
      const drawArcadeGhost = (c: CanvasRenderingContext2D) => {
        c.fillStyle = offWhite;
        c.strokeStyle = ink;
        c.lineWidth = 3;
        c.beginPath();
        c.arc(0, -4, 15, Math.PI, 0, false);
        c.lineTo(15, 16);
        c.lineTo(10, 11);
        c.lineTo(5, 16);
        c.lineTo(0, 11);
        c.lineTo(-5, 16);
        c.lineTo(-10, 11);
        c.lineTo(-15, 16);
        c.closePath();
        c.fill();
        c.stroke();
        // Eyes
        c.fillStyle = ink;
        c.beginPath();
        c.arc(-5, -4, 2.5, 0, Math.PI * 2);
        c.arc(5, -4, 2.5, 0, Math.PI * 2);
        c.fill();
      };

      // 7. Code Tag `< />` Doodle
      const drawCodeTag = (c: CanvasRenderingContext2D) => {
        c.strokeStyle = ink;
        c.lineWidth = 3.5;
        c.beginPath();
        // <
        c.moveTo(-11, -10);
        c.lineTo(-21, 0);
        c.lineTo(-11, 10);
        // /
        c.moveTo(4, -13);
        c.lineTo(-4, 13);
        // >
        c.moveTo(11, -10);
        c.lineTo(21, 0);
        c.lineTo(11, 10);
        c.stroke();
      };

      // 8. Retro Cassette Tape Doodle
      const drawCassette = (c: CanvasRenderingContext2D) => {
        c.fillStyle = offWhite;
        c.strokeStyle = ink;
        c.lineWidth = 3;
        c.beginPath();
        c.roundRect(-22, -14, 44, 28, 4);
        c.fill();
        c.stroke();
        c.strokeRect(-15, -7, 30, 11);
        c.fillStyle = teal;
        c.beginPath();
        c.arc(-8, -1.5, 3, 0, Math.PI * 2);
        c.arc(8, -1.5, 3, 0, Math.PI * 2);
        c.fill();
      };

      // 9. Headphones Doodle
      const drawHeadphones = (c: CanvasRenderingContext2D) => {
        c.strokeStyle = ink;
        c.fillStyle = teal;
        c.lineWidth = 3.2;
        c.beginPath();
        c.arc(0, 2, 16, Math.PI, 0, false);
        c.stroke();
        c.beginPath();
        c.roundRect(-20, 0, 7, 14, 3);
        c.roundRect(13, 0, 7, 14, 3);
        c.fill();
        c.stroke();
      };

      // 10. Coffee Mug with Steam Doodle
      const drawMug = (c: CanvasRenderingContext2D) => {
        c.fillStyle = offWhite;
        c.strokeStyle = ink;
        c.lineWidth = 3;
        c.beginPath();
        c.roundRect(-13, -6, 22, 22, [2, 2, 7, 7]);
        c.fill();
        c.stroke();
        // Handle
        c.beginPath();
        c.arc(9, 5, 6, -Math.PI / 2, Math.PI / 2, false);
        c.stroke();
        // Steam lines
        c.beginPath();
        c.moveTo(-6, -11);
        c.quadraticCurveTo(-9, -16, -5, -20);
        c.moveTo(2, -11);
        c.quadraticCurveTo(-1, -16, 3, -20);
        c.stroke();
      };

      // 11. UFO Spaceship Doodle
      const drawUfo = (c: CanvasRenderingContext2D) => {
        c.strokeStyle = ink;
        c.lineWidth = 3;
        // Dome
        c.fillStyle = teal;
        c.beginPath();
        c.arc(0, -3, 10, Math.PI, 0, false);
        c.fill();
        c.stroke();
        // Saucer body
        c.fillStyle = offWhite;
        c.beginPath();
        c.ellipse(0, 0, 22, 6.5, 0, 0, Math.PI * 2);
        c.fill();
        c.stroke();
      };

      // 12. Geometric Zig-Zag / Memphis Squiggle Doodle
      const drawZigZag = (c: CanvasRenderingContext2D) => {
        c.strokeStyle = slate;
        c.lineWidth = 3.4;
        c.beginPath();
        c.moveTo(-20, 6);
        c.lineTo(-10, -8);
        c.lineTo(0, 6);
        c.lineTo(10, -8);
        c.lineTo(20, 6);
        c.stroke();
      };

      const doodles: Array<{
        x: number;
        y: number;
        rot: number;
        scale: number;
        kind:
          | 'gamepad'
          | 'cube'
          | 'planet'
          | 'bolt'
          | 'plane'
          | 'ghost'
          | 'code'
          | 'cassette'
          | 'headphones'
          | 'mug'
          | 'ufo'
          | 'zigzag';
      }> = [
        // Row 1
        { x: 110, y: 110, rot: -0.15, scale: 1.0, kind: 'gamepad' },
        { x: 315, y: 85, rot: 0.18, scale: 0.95, kind: 'cube' },
        { x: 520, y: 125, rot: -0.1, scale: 0.95, kind: 'code' },
        { x: 725, y: 95, rot: 0.14, scale: 1.0, kind: 'planet' },
        { x: 915, y: 120, rot: -0.2, scale: 0.95, kind: 'bolt' },

        // Row 2
        { x: 205, y: 265, rot: 0.12, scale: 0.95, kind: 'plane' },
        { x: 420, y: 245, rot: -0.16, scale: 0.95, kind: 'ghost' },
        { x: 630, y: 275, rot: 0.15, scale: 0.95, kind: 'headphones' },
        { x: 830, y: 255, rot: -0.12, scale: 0.95, kind: 'mug' },
        { x: 45, y: 285, rot: 0.22, scale: 0.9, kind: 'zigzag' },

        // Row 3
        { x: 135, y: 445, rot: -0.18, scale: 0.95, kind: 'cassette' },
        { x: 335, y: 420, rot: 0.14, scale: 0.95, kind: 'ufo' },
        { x: 535, y: 460, rot: -0.12, scale: 1.0, kind: 'cube' },
        { x: 745, y: 430, rot: 0.18, scale: 0.95, kind: 'gamepad' },
        { x: 935, y: 455, rot: -0.15, scale: 0.9, kind: 'code' },

        // Row 4
        { x: 230, y: 625, rot: 0.14, scale: 0.95, kind: 'bolt' },
        { x: 440, y: 605, rot: -0.18, scale: 1.0, kind: 'planet' },
        { x: 645, y: 635, rot: 0.12, scale: 0.95, kind: 'plane' },
        { x: 850, y: 615, rot: -0.14, scale: 0.95, kind: 'ghost' },
        { x: 55, y: 640, rot: 0.16, scale: 0.95, kind: 'mug' },

        // Row 5
        { x: 120, y: 800, rot: -0.14, scale: 0.95, kind: 'headphones' },
        { x: 320, y: 785, rot: 0.16, scale: 0.95, kind: 'zigzag' },
        { x: 525, y: 815, rot: -0.18, scale: 0.95, kind: 'ufo' },
        { x: 730, y: 790, rot: 0.12, scale: 0.95, kind: 'cassette' },
        { x: 920, y: 810, rot: -0.15, scale: 0.95, kind: 'cube' },

        // Row 6
        { x: 215, y: 950, rot: 0.18, scale: 0.9, kind: 'code' },
        { x: 425, y: 935, rot: -0.14, scale: 0.95, kind: 'gamepad' },
        { x: 635, y: 955, rot: 0.16, scale: 0.9, kind: 'bolt' },
        { x: 835, y: 940, rot: -0.18, scale: 0.95, kind: 'planet' },
      ];

      for (let i = 0; i < doodles.length; i++) {
        const d = doodles[i];
        drawTiled(d.x, d.y, d.rot, d.scale, (c) => {
          switch (d.kind) {
            case 'gamepad':
              drawGamepad(c);
              break;
            case 'cube':
              drawWireCube(c);
              break;
            case 'planet':
              drawPlanet(c);
              break;
            case 'bolt':
              drawBolt(c);
              break;
            case 'plane':
              drawPaperPlane(c);
              break;
            case 'ghost':
              drawArcadeGhost(c);
              break;
            case 'code':
              drawCodeTag(c);
              break;
            case 'cassette':
              drawCassette(c);
              break;
            case 'headphones':
              drawHeadphones(c);
              break;
            case 'mug':
              drawMug(c);
              break;
            case 'ufo':
              drawUfo(c);
              break;
            case 'zigzag':
              drawZigZag(c);
              break;
          }
        });
      }

      // Small geometric cross-marks (+) and triangles (△) scattered between main doodles
      const accents: Array<[number, number, 'plus' | 'tri' | 'box']> = [
        [185, 65, 'plus'],
        [395, 155, 'tri'],
        [615, 85, 'box'],
        [815, 165, 'plus'],
        [115, 355, 'tri'],
        [285, 355, 'plus'],
        [505, 345, 'box'],
        [755, 340, 'tri'],
        [195, 535, 'box'],
        [385, 520, 'plus'],
        [685, 535, 'tri'],
        [825, 520, 'plus'],
        [145, 715, 'plus'],
        [305, 705, 'tri'],
        [585, 710, 'box'],
        [765, 705, 'plus'],
        [85, 890, 'tri'],
        [495, 895, 'plus'],
        [745, 885, 'box'],
      ];

      for (let i = 0; i < accents.length; i++) {
        const [ax, ay, type] = accents[i];
        drawTiled(ax, ay, i * 0.4, 1, (c) => {
          c.strokeStyle = i % 2 === 0 ? ink : slate;
          c.lineWidth = 2.6;
          c.beginPath();
          if (type === 'plus') {
            c.moveTo(-6, 0);
            c.lineTo(6, 0);
            c.moveTo(0, -6);
            c.lineTo(0, 6);
          } else if (type === 'tri') {
            c.moveTo(0, -7);
            c.lineTo(7, 6);
            c.lineTo(-7, 6);
            c.closePath();
          } else {
            c.rect(-5.5, -5.5, 11, 11);
          }
          c.stroke();
        });
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.flipY = false;
    if (targetSize < size) {
      tex.generateMipmaps = false;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = 1;
    } else {
      tex.anisotropy = anisotropy;
    }
    tex.needsUpdate = true;
    return tex;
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
      doorMesh.receiveShadow = false;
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

  private updateCameraFlyAndParallax(dt: number, flyDt = dt) {
    if (this.exploreCtrl?.isActive()) {
      this.exploreCtrl.update(dt, flyDt);
      return;
    }

    const step = Math.min(dt || 0.016, 0.05);
    if (this.camFly) {
      const flyStep = Math.min(flyDt || 0.016, 0.25);
      this.camFly.t += flyStep / this.camFly.dur;
      const k = Math.min(1.0, this.camFly.t);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      this.baseCamPos.lerpVectors(this.camFly.fromPos, this.camFly.toPos, e);
      this.baseCamTarget.lerpVectors(this.camFly.fromTarget, this.camFly.toTarget, e);
      if (k >= 1.0) this.camFly = null;
    }

    const damp = 1.0 - Math.exp(-step * 3.4);
    this.hoverMouse.x += (this.hoverMouse.tx - this.hoverMouse.x) * damp;
    this.hoverMouse.y += (this.hoverMouse.ty - this.hoverMouse.y) * damp;
    if (Math.abs(this.hoverMouse.tx - this.hoverMouse.x) < 0.0008) {
      this.hoverMouse.x = this.hoverMouse.tx;
    }
    if (Math.abs(this.hoverMouse.ty - this.hoverMouse.y) < 0.0008) {
      this.hoverMouse.y = this.hoverMouse.ty;
    }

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
      tPx = 0;
      tPy = 0;
      tYaw = 0;
      tPitch = 0;
    }
    if (this.camFly) {
      tPx *= 0.35;
      tPy *= 0.35;
      tYaw *= 0.35;
      tPitch *= 0.35;
    }
    const ampRate = this.camMode === 'works' ? 9.0 : 5.0;
    const ampDamp = 1.0 - Math.exp(-step * ampRate);
    this.parAmp.px += (tPx - this.parAmp.px) * ampDamp;
    this.parAmp.py += (tPy - this.parAmp.py) * ampDamp;
    this.parAmp.yaw += (tYaw - this.parAmp.yaw) * ampDamp;
    this.parAmp.pitch += (tPitch - this.parAmp.pitch) * ampDamp;

    if (this.camMode === 'works' && (!this.camFly || this.camFly.t >= 0.85)) {
      this.parAmp.px = 0;
      this.parAmp.py = 0;
      this.parAmp.yaw = 0;
      this.parAmp.pitch = 0;
    }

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

  private isPhoneBlockingMonitor(): boolean {
    return this.isPhoneContactsOpen() || (this.phoneRig?.getProgress() ?? 0) > 0.005;
  }

  private syncMonitorViewportRect() {
    if (this.camMode !== 'works' && this.lastMonitorRect === null) return;
    const baseFov = getBaseCameraFov(this.viewportW, this.viewportH);
    if (!this.isPhoneBlockingMonitor() && Math.abs(this.camera.fov - baseFov) < 0.01 && this.camera.fov !== baseFov) {
      this.camera.fov = baseFov;
      this.camera.updateProjectionMatrix();
    }
    const fovSettled = Math.abs(this.camera.fov - baseFov) < 0.005;
    const shouldShow =
      this.camMode === 'works' &&
      !this.camFly &&
      !this.isPhoneBlockingMonitor() &&
      fovSettled &&
      !this.isExploreMode() &&
      this.monitorOS !== null;

    if (!shouldShow) {
      if (this.lastMonitorRect !== null) {
        this.lastMonitorRect = null;
        this.callbacks.onMonitorViewportChange(null);
      }
      return;
    }

    const nextRect = this.monitorOS!.getViewportRect(this.viewportW, this.viewportH);
    if (!nextRect) {
      if (this.lastMonitorRect !== null) {
        this.lastMonitorRect = null;
        this.callbacks.onMonitorViewportChange(null);
      }
      return;
    }

    const prev = this.lastMonitorRect;
    const changed =
      !prev ||
      Math.abs(prev.left - nextRect.left) > 0.5 ||
      Math.abs(prev.top - nextRect.top) > 0.5 ||
      Math.abs(prev.width - nextRect.width) > 0.5 ||
      Math.abs(prev.height - nextRect.height) > 0.5;

    if (changed) {
      this.lastMonitorRect = nextRect;
      this.callbacks.onMonitorViewportChange(nextRect);
    }
  }

  private renderScene(isDynamicGeometry = true, motionBlurScale = 0, dtSec = 0.01667) {
    const forceDynamicMirror = this.isExploreMode();
    // Update the scene's world matrices once at the top of the frame, then skip redundant
    // scene.updateMatrixWorld() traversals inside planarMirrors.render and postProcess.render.
    this.scene.updateMatrixWorld();
    const keepMirrorAutoUpdate = this.isExploreMode() && this.isPhoneBlockingMonitor();
    const prevSceneMatrixAuto = this.scene.matrixWorldAutoUpdate;
    if (!keepMirrorAutoUpdate) {
      this.scene.matrixWorldAutoUpdate = false;
    }
    try {
      try {
        this.planarMirrors?.render(
          this.renderer,
          this.scene,
          this.camera,
          forceDynamicMirror,
          this.handleBeforeMirrorRender,
          this.handleAfterMirrorRender,
          this.camFly !== null,
        );
      } catch (e) {
        console.error('Mirror render error:', e);
      }
      this.scene.matrixWorldAutoUpdate = false;
      this.postProcess.render(
        this.renderer,
        this.scene,
        this.camera,
        this.meshEntries,
        this.dustMotes,
        this.normalPassHidden,
        isDynamicGeometry,
        this.staticNormalBatch,
        motionBlurScale,
        dtSec,
      );
    } finally {
      this.scene.matrixWorldAutoUpdate = prevSceneMatrixAuto;
    }
  }

  private afterSoftwareDraw(cb: () => void, paceMs: number) {
    const scheduleDone = () => {
      if (this.disposed || this.isTabHidden) return;
      if (paceMs <= 0) {
        cb();
      } else {
        this.softwareSleepPending = true;
        this.timerId = window.setTimeout(() => {
          this.softwareSleepPending = false;
          cb();
        }, paceMs);
      }
    };

    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.softwareSleepPending = paceMs > 0;
      this.timerId = window.setTimeout(() => {
        this.softwareSleepPending = false;
        cb();
      }, Math.max(16, paceMs));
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
        this.timerId = window.setTimeout(poll, 4);
      } else {
        if (sync) gl.deleteSync(sync);
        scheduleDone();
      }
    };
    this.timerId = window.setTimeout(poll, 4);
  }

  private scheduleNextFrame() {
    if (!this.sceneLoaded || this.disposed || this.isTabHidden) return;
    this.softwareSleepPending = false;
    this.frameId = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    if (this.disposed || this.isTabHidden) return;
    this.softwareSleepPending = false;
    const workStart = performance.now();
    const rawDt = Math.min(Math.max(0, (now - this.lastFrameTime) / 1000), 0.25);
    const dt = Math.min(rawDt, 0.1);
    this.lastFrameTime = now;
    const nowSec = now * 0.001;

    const isMonitorBooting = this.monitorOS?.getPowerState() === 'booting';

    const isParallaxSettled =
      Math.abs(this.hoverMouse.tx - this.hoverMouse.x) < 0.002 &&
      Math.abs(this.hoverMouse.ty - this.hoverMouse.y) < 0.002;

    const plan = computeSceneRenderPlan({
      camMode: this.camMode,
      isCameraFlying: this.camFly !== null,
      isPhoneActive: this.isPhoneBlockingMonitor(),
      isExploreActive: this.isExploreMode(),
      isBookAnimating: this.bookRig?.isAnimating() ?? false,
      hasMonitorOverlayRect: this.lastMonitorRect !== null,
      worksSettledFrames: this.worksSettledFrames,
      sceneDirty: this.sceneDirty,
      isOccluded: this.isOccluded,
      isSoftwareGl: this.isSoftwareGl,
      isMonitorBooting,
      isParallaxSettled,
      idleSettledFrames: this.idleSettledFrames,
      isIntroRevealing: this.isIntroRevealing,
    });
    this.worksSettledFrames = plan.nextWorksSettledFrames;
    this.idleSettledFrames = plan.nextIdleSettledFrames;

    const monitorOverlayOccluded =
      this.lastMonitorRect !== null && !this.isPhoneBlockingMonitor();

    const monPowerState = this.monitorOS?.getPowerState() ?? 'off';

    if (plan.shouldRender3D) {
      const wasBookAnimating = this.bookRig?.isAnimating() ?? false;
      const wasPhoneActive = this.isPhoneBlockingMonitor();
      const wasCamFlying = this.camFly !== null;
      this.moteMat.uniforms.uTime.value = nowSec;
      this.kotatsuRig?.update(nowSec);
      this.bookRig?.update(dt);
      this.updateCameraFlyAndParallax(dt, rawDt);
      this.syncAboutHudReady();
      speakerSpatialAudio.updateListenerFromCamera(this.camera);
      this.phoneRig?.update(nowSec, dt);
      this.syncMonitorViewportRect();
      if (monPowerState !== 'off') {
        const isMirrorVisible = this.planarMirrors?.isAnyMirrorInFrustum(this.camera) ?? false;
        const monUpdated =
          this.monitorOS?.update(
            nowSec,
            monitorOverlayOccluded,
            this.camFly !== null,
            isMirrorVisible,
          ) ?? false;
        if (monUpdated) {
          this.postProcess.invalidateStaticBackdrop();
        }
      }
      const isCameraNavigating = wasCamFlying || this.camFly !== null;
      const isDynamicGeometry =
        this.isExploreMode() ||
        wasBookAnimating ||
        (this.bookRig?.isAnimating() ?? false) ||
        wasPhoneActive ||
        this.isPhoneBlockingMonitor() ||
        isCameraNavigating;
      const motionBlurScale = isCameraNavigating
        ? 1.0
        : this.isExploreMode()
          ? 0.75
          : 0.0;
      this.renderScene(isDynamicGeometry, motionBlurScale, rawDt || dt);
      this.sceneDirty = false;
    } else if (!this.isOccluded && monPowerState !== 'off') {
      const isMirrorVisible =
        !monitorOverlayOccluded &&
        (this.planarMirrors?.isAnyMirrorInFrustum(this.camera) ?? false);
      const monUpdated =
        this.monitorOS?.update(
          nowSec,
          monitorOverlayOccluded,
          this.camFly !== null,
          isMirrorVisible,
        ) ?? false;
      this.sceneDirty = false;
      if (monUpdated && !monitorOverlayOccluded) {
        this.markSceneDirty(isMirrorVisible);
      }
    } else {
      this.sceneDirty = false;
    }

    const workMs = performance.now() - workStart;
    this.perfSampleFrames += 1;
    this.perfWorkMsAcc += workMs;
    const sampleElapsedMs = now - this.perfLastEmitTime;
    if (sampleElapsedMs >= 500) {
      const fps = Math.max(0, Math.round((this.perfSampleFrames * 1000) / sampleElapsedMs));
      const cpu = Math.min(100, Math.max(0, Math.round((this.perfWorkMsAcc / sampleElapsedMs) * 100)));
      const frameMs = sampleElapsedMs / Math.max(1, this.perfSampleFrames);
      this.perfLastEmitTime = now;
      this.perfSampleFrames = 0;
      this.perfWorkMsAcc = 0;
      if (fps !== this.lastEmittedFps || cpu !== this.lastEmittedCpu) {
        this.lastEmittedFps = fps;
        this.lastEmittedCpu = cpu;
        this.callbacks.onPerfUpdate?.({ fps, cpu, frameMs });
      }
    }

    if (this.isSoftwareGl) {
      if (plan.shouldRender3D) {
        this.afterSoftwareDraw(() => {
          if (!this.disposed && !this.isTabHidden) {
            this.frameId = requestAnimationFrame(this.tick);
          }
        }, plan.softwarePaceMs);
      } else {
        const canDeepSleep =
          !this.isIntroRevealing &&
          !this.isOccluded &&
          this.idleSettledFrames >= 1 &&
          this.camMode !== 'works' &&
          this.camMode !== 'explore' &&
          !this.camFly &&
          !this.isPhoneBlockingMonitor() &&
          !(this.bookRig?.isAnimating() ?? false) &&
          (this.monitorOS?.getPowerState() ?? 'off') === 'off';
        this.softwareSleepPending = true;
        if (!canDeepSleep) {
          this.timerId = window.setTimeout(() => {
            this.softwareSleepPending = false;
            if (!this.disposed && !this.isTabHidden) {
              this.frameId = requestAnimationFrame(this.tick);
            }
          }, Math.max(60, plan.softwarePaceMs));
        }
      }
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private isTargetingAdaptedPose(targetMode: AdaptedCameraMode, posePos: THREE.Vector3, poseTarget: THREE.Vector3): boolean {
    if (this.camMode !== targetMode) return false;
    if (this.camFly) {
      return isPoseMatch(this.camFly.toPos, this.camFly.toTarget, posePos, poseTarget);
    }
    return isPoseMatch(this.baseCamPos, this.baseCamTarget, posePos, poseTarget);
  }

  // Public BedroomSceneHandle API
  focusAboutBook() {
    this.markNavAction();
    if (this.isPhoneContactsOpen()) this.setPhoneContactsOpen(false);
    this.monitorOS?.clearHover();
    const pose = this.getAdaptedPose('bookOpen');
    const alreadyTargetingBook = this.isTargetingAdaptedPose('bookOpen', pose.pos, pose.target);
    if (alreadyTargetingBook && (this.bookRig?.getPageState().page ?? 0) >= 1) {
      return;
    }
    const prevMode = this.camMode;
    this.camMode = 'bookOpen';
    this.markSceneDirty();
    if (prevMode !== 'bookOpen') {
      this.callbacks.onSectionChange('about');
    }
    if (!alreadyTargetingBook) {
      this.startCameraFly(pose.pos, pose.target, ABOUT_CAMERA_OPEN_DUR_SEC);
    }
    this.bookRig?.openFromHud();
    this.syncAboutHudReady();
  }

  turnBookPage(direction: 'next' | 'prev'): boolean {
    if (!this.bookRig || this.camMode !== 'bookOpen') return false;
    this.markNavAction();
    const turned = this.bookRig.turnPage(direction, false);
    if (turned) {
      this.markSceneDirty();
    }
    return turned;
  }

  focusWorksDesktop() {
    if (!this.monitorOS) return;
    this.markNavAction();
    if (this.isPhoneContactsOpen()) this.setPhoneContactsOpen(false);
    const worksPose = this.getAdaptedPose('works');
    const alreadyTargetingWorks = this.isTargetingAdaptedPose(
      'works',
      worksPose.pos,
      worksPose.target,
    );
    if (alreadyTargetingWorks && this.monitorOS.getPowerState() !== 'off') {
      return;
    }
    this.bookRig?.closeFromHud();
    this.monitorOS.powerOn();
    if (alreadyTargetingWorks && !this.camFly) {
      this.parAmp.px = 0;
      this.parAmp.py = 0;
      this.parAmp.yaw = 0;
      this.parAmp.pitch = 0;
    }
    const prevMode = this.camMode;
    this.camMode = 'works';
    this.syncAboutHudReady();
    this.markSceneDirty();
    if (prevMode !== 'works') {
      this.callbacks.onSectionChange('works');
    }
    if (!alreadyTargetingWorks) {
      this.startCameraFly(worksPose.pos, worksPose.target, 1.05);
    }
  }

  setActiveDesktopApp(appId: import('../components/desktop/types').DesktopAppId | null) {
    this.monitorOS?.setActiveApp(appId);
    if (!this.monitorOS || this.monitorOS.getPowerState() === 'off') {
      return;
    }
    const overlayOpaqueInWorks =
      this.camMode === 'works' &&
      !this.camFly &&
      !this.isPhoneBlockingMonitor() &&
      !this.isExploreMode() &&
      this.lastMonitorRect !== null;
    if (!overlayOpaqueInWorks) {
      this.markSceneDirty();
    }
  }

  syncDesktopState(state: DesktopSyncedState) {
    const changed = this.monitorOS?.syncDesktopState(state) ?? false;
    if (!changed) return;
    const overlayOpaqueInWorks =
      this.camMode === 'works' &&
      !this.camFly &&
      !this.isPhoneBlockingMonitor() &&
      !this.isExploreMode() &&
      this.lastMonitorRect !== null;
    if (!overlayOpaqueInWorks) {
      this.markSceneDirty();
    }
  }

  setPhoneContactsOpen(isOpen: boolean) {
    if (isOpen === this.isPhoneContactsOpen()) {
      return;
    }
    this.markNavAction();
    this.desiredPhoneOpen = isOpen;
    if (isOpen && !this.phoneRig) {
      void this.ensurePhoneRig();
    } else {
      this.phoneRig?.setOpen(isOpen);
    }
    if (isOpen && this.lastMonitorRect !== null) {
      this.lastMonitorRect = null;
      this.callbacks.onMonitorViewportChange(null);
    }
    this.markSceneDirty();
    this.callbacks.onPhoneOpenChange(isOpen);
  }

  isPhoneContactsOpen(): boolean {
    return this.phoneRig ? this.phoneRig.isOpen() : this.desiredPhoneOpen;
  }

  showPhoneToast(message: string) {
    if (!this.phoneRig) {
      this.pendingPhoneToast = message;
      void this.ensurePhoneRig();
      return;
    }
    this.phoneRig.showToast(message);
    this.markSceneDirty();
  }

  setOccluded(occluded: boolean) {
    if (this.isOccluded === occluded) return;
    this.isOccluded = occluded;
    if (!occluded && !this.disposed && this.sceneLoaded) {
      this.lastFrameTime = performance.now();
      this.markSceneDirty();
    }
  }

  notifyRevealComplete() {
    if (this.disposed || this.postRevealStarted) return;
    this.postRevealStarted = true;
    this.isIntroRevealing = false;
    window.clearTimeout(this.introRevealSafetyTimerId);
    this.introRevealSafetyTimerId = 0;
    this.markSceneDirty();
    void this.upgradeToHighResTextures();
    this.armStage2OnFirstInteraction();
  }

  private async upgradeToHighResTextures(): Promise<void> {
    if (this.disposed || this.highResUpgradeStarted) return;
    this.highResUpgradeStarted = true;
    if (this.pendingHighResTextureTasks.length === 0) return;

    const tasks = this.pendingHighResTextureTasks.splice(0, this.pendingHighResTextureTasks.length);
    const hasRemapTasks = tasks.some((t) => t.kind === 'remap-upgrade');
    const remapPool = hasRemapTasks ? createTextureRemapPool(2) : null;
    if (remapPool) {
      this.activeRemapPool = remapPool;
    }

    const waitUntilIdleOfNav = async () => {
      while (!this.disposed && this.isNavTransitionActive()) {
        await new Promise<void>((resolve) => {
          const id = window.setTimeout(resolve, 140);
          this.secondaryTimerIds.push(id);
        });
      }
    };

    const sleepIdleSlice = (ms: number) =>
      new Promise<void>((resolve) => {
        const id = window.setTimeout(resolve, ms);
        this.secondaryTimerIds.push(id);
      });

    const uploadHighResToGpu = (tex: THREE.Texture) => {
      if (typeof this.renderer.initTexture === 'function') {
        try {
          this.renderer.initTexture(tex);
        } catch {
          // Will upload on next render bind if initTexture is unsupported
        }
      }
    };

    try {
      // Allow initial post-reveal frames and any immediate user navigation click to settle first
      await sleepIdleSlice(350);
      let swappedSinceRefresh = 0;
      for (let i = 0; i < tasks.length; i++) {
        if (this.disposed) return;
        await waitUntilIdleOfNav();
        if (this.disposed) return;

        const task = tasks[i];
        if (task.kind === 'direct-swap') {
          const highRes = task.highResTex;
          highRes.anisotropy = task.anisotropy;
          highRes.generateMipmaps = true;
          highRes.minFilter = THREE.LinearMipmapLinearFilter;
          highRes.magFilter = THREE.LinearFilter;
          highRes.needsUpdate = true;
          uploadHighResToGpu(highRes);
          swapMaterialTextureReferences(this.progressiveLambertMats, task.lowResTex, highRes);
          swappedSinceRefresh += 1;
        } else if (task.kind === 'doodle-wall-upgrade') {
          const highResWall = this.buildDoodleWallTexture(task.anisotropy, 1024);
          this.progressiveHighResTextures.push(highResWall);
          await waitUntilIdleOfNav();
          if (this.disposed) return;
          uploadHighResToGpu(highResWall);
          swapMaterialTextureReferences(this.progressiveLambertMats, task.lowResTex, highResWall);
          swappedSinceRefresh += 1;
        } else if (task.kind === 'remap-upgrade' && remapPool) {
          const canvas = document.createElement('canvas');
          canvas.width = task.fullW;
          canvas.height = task.fullH;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(task.srcImg as CanvasImageSource, 0, 0, task.fullW, task.fullH);
            const imgData = ctx.getImageData(0, 0, task.fullW, task.fullH);
            await yieldToMain();
            if (this.disposed) return;

            const remapped = await remapPool.remap({
              kind: task.remapKind,
              pixels: imgData.data,
              width: task.fullW,
              height: task.fullH,
              materialName: task.materialName,
            });
            if (this.disposed) return;
            await waitUntilIdleOfNav();
            if (this.disposed) return;

            ctx.putImageData(new ImageData(remapped, task.fullW, task.fullH), 0, 0);
            await yieldToMain();
            if (this.disposed) return;
            await waitUntilIdleOfNav();
            if (this.disposed) return;

            const highResTex = new THREE.CanvasTexture(canvas);
            highResTex.colorSpace = THREE.SRGBColorSpace;
            highResTex.wrapS = task.srcTex.wrapS;
            highResTex.wrapT = task.srcTex.wrapT;
            highResTex.flipY = task.srcTex.flipY;
            highResTex.anisotropy = task.anisotropy;
            highResTex.generateMipmaps = true;
            highResTex.minFilter = THREE.LinearMipmapLinearFilter;
            highResTex.magFilter = THREE.LinearFilter;
            highResTex.needsUpdate = true;

            uploadHighResToGpu(highResTex);
            swapMaterialTextureReferences(this.progressiveLambertMats, task.lowResTex, highResTex);
            if (task.cacheKey) {
              this.pinkTexCache.set(task.cacheKey, highResTex);
            } else {
              this.progressiveHighResTextures.push(highResTex);
            }
            swappedSinceRefresh += 1;
          }
        }

        if (swappedSinceRefresh >= 4 && !this.isNavTransitionActive()) {
          swappedSinceRefresh = 0;
          this.postProcess.invalidateStaticBackdrop();
          this.markSceneDirty(false);
        }

        await sleepIdleSlice(65);
      }

      if (!this.disposed) {
        await waitUntilIdleOfNav();
        if (!this.disposed) {
          this.postProcess.invalidateStaticBackdrop();
          this.markSceneDirty(true);
        }
      }
    } finally {
      remapPool?.dispose();
      if (this.activeRemapPool === remapPool) {
        this.activeRemapPool = null;
      }
    }
  }

  private applyExploreMode(enable: boolean, skipReturnFly: boolean) {
    if (!this.exploreCtrl) return;
    if (enable) {
      this.monitorOS?.clearHover();
      this.bookRig?.closeFromHud();
      this.camFly = null;
      this.camMode = 'explore';
      this.syncAboutHudReady();
      this.hoverMouse.x = 0;
      this.hoverMouse.y = 0;
      this.hoverMouse.tx = 0;
      this.hoverMouse.ty = 0;
      this.parAmp.px = 0;
      this.parAmp.py = 0;
      this.parAmp.yaw = 0;
      this.parAmp.pitch = 0;
      if (this.lastMonitorRect !== null) {
        this.lastMonitorRect = null;
        this.callbacks.onMonitorViewportChange(null);
      }
      this.lastFrameTime = performance.now();
    }
    this.markSceneDirty();
    this.exploreCtrl.setActive(enable, skipReturnFly, (syncedPos, syncedTarget, skipFly) => {
      this.desiredExploreActive = false;
      this.baseCamPos.copy(syncedPos);
      this.baseCamTarget.copy(syncedTarget);
      if (!skipFly) {
        this.camMode = 'default';
        this.markSceneDirty();
        this.callbacks.onSectionChange(null);
        const pose = this.getAdaptedPose('default');
        this.startCameraFly(pose.pos, pose.target, 1.05);
      }
    });
    this.callbacks.onExploreModeChange(this.exploreCtrl.isActive());
  }

  setExploreMode(enable: boolean, skipReturnFly = false) {
    if (!this.exploreCtrlOptions) return;
    if (this.isPhoneContactsOpen()) this.setPhoneContactsOpen(false);
    if (enable === this.isExploreMode()) return;
    this.desiredExploreActive = enable;
    this.desiredExploreSkipReturnFly = skipReturnFly;
    if (!this.exploreCtrl) {
      if (enable) {
        this.callbacks.onExploreModeChange(true);
        void this.ensureExploreController();
      } else {
        this.callbacks.onExploreModeChange(false);
      }
      return;
    }
    this.applyExploreMode(enable, skipReturnFly);
  }

  isExploreMode(): boolean {
    return this.exploreCtrl ? this.exploreCtrl.isActive() : this.desiredExploreActive;
  }

  setExploreMoveInput(right: number, forward: number) {
    this.exploreCtrl?.setVirtualMove(right, forward);
  }

  toggleExploreFreeLook() {
    this.exploreCtrl?.toggleFreeLook();
  }

  resetCamera() {
    if (this.isExploreMode()) return;
    if (this.isPhoneContactsOpen()) this.setPhoneContactsOpen(false);
    const pose = this.getAdaptedPose('default');
    const alreadyTargetingDefault = this.isTargetingAdaptedPose('default', pose.pos, pose.target);
    if (alreadyTargetingDefault && (this.bookRig?.getPageState().page ?? 0) === 0) {
      return;
    }
    this.monitorOS?.clearHover();
    this.bookRig?.closeFromHud();
    const prevMode = this.camMode;
    this.camMode = 'default';
    this.syncAboutHudReady();
    this.markSceneDirty();
    if (prevMode !== 'default') {
      this.callbacks.onSectionChange(null);
    }
    if (!alreadyTargetingDefault) {
      this.startCameraFly(pose.pos, pose.target, ABOUT_CAMERA_CLOSE_DUR_SEC);
    }
  }

  dispose() {
    this.disposed = true;
    this.preloadAbort.abort();
    this.activeRemapPool?.dispose();
    this.activeRemapPool = null;
    this.removeStage2InteractionListeners?.();
    cancelAnimationFrame(this.frameId);
    cancelAnimationFrame(this.resizeRafId);
    window.clearTimeout(this.timerId);
    window.clearTimeout(this.avatarPreloadTimerId);
    window.clearTimeout(this.avatarWarmupTimerId);
    window.clearTimeout(this.loadFinishTimerId);
    window.clearTimeout(this.introRevealSafetyTimerId);
    for (let i = 0; i < this.secondaryTimerIds.length; i++) {
      window.clearTimeout(this.secondaryTimerIds[i]);
    }
    this.secondaryTimerIds.length = 0;

    window.removeEventListener('pointermove', this.onWindowPointerMove);
    window.removeEventListener('pointerleave', this.onWindowPointerLeave);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.renderer.domElement.removeEventListener('pointerdown', this.onCanvasPointerDown);
    this.renderer.domElement.removeEventListener('pointerup', this.onCanvasPointerUp);
    this.renderer.domElement.removeEventListener('pointermove', this.onCanvasPointerMove);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onWebGLContextLost);
    this.renderer.domElement.removeEventListener(
      'webglcontextrestored',
      this.onWebGLContextRestored,
    );

    this.staticNormalBatch?.dispose();
    this.staticNormalBatch = null;
    this.exploreAvatarGroup = null;
    this.bookRig?.dispose();
    this.kotatsuRig?.dispose();
    this.medicalShelfRig?.dispose();
    this.pianoRig?.dispose();
    this.cornerPropsRig?.dispose();
    this.wallFramesRig?.dispose();
    this.monitorOS?.dispose();
    this.phoneRig?.dispose();
    this.exploreCtrl?.dispose();
    this.planarMirrors?.dispose();
    this.windowParallax?.dispose();
    this.postProcess.dispose();

    this.moteGeo.dispose();
    this.moteMat.dispose();
    this.normalMatFront.dispose();
    this.normalMatDouble.dispose();
    this.normalMaskMat.dispose();
    this.pinkTexCache.forEach((tex) => tex.dispose());
    this.pinkTexCache.clear();
    for (let i = 0; i < this.progressiveHighResTextures.length; i++) {
      this.progressiveHighResTextures[i].dispose();
    }
    this.progressiveHighResTextures.length = 0;
    for (let i = 0; i < this.pendingHighResTextureTasks.length; i++) {
      this.pendingHighResTextureTasks[i].lowResTex.dispose();
    }
    this.pendingHighResTextureTasks.length = 0;
    this.retainedHighResSourceTextures.clear();
    this.progressiveLambertMats.length = 0;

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
    this.statueMeshes = [];
    this.statueHitBox = null;
    this.normalPassHidden = [];

    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
