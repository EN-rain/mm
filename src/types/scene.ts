import type * as THREE from 'three';
import type { DesktopAppId } from '../components/desktop/types';

export type NavSection = 'about' | 'works' | 'contacts' | 'explore';

export type MonitorPowerState = 'off' | 'booting' | 'on';

export interface MonitorViewportRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface CertificatePreviewItem {
  id: string;
  title: string;
  issuer: string;
  src: string;
}

export interface BookPageState {
  page: number;
  totalPages: number;
}

export interface PerfMetrics {
  fps: number;
  cpu: number;
  frameMs: number;
}

export interface SceneCallbacks {
  onProgress: (pct: number, label: string) => void;
  onLoaded: () => void;
  onPhoneOpenChange: (isOpen: boolean) => void;
  onOpenLetterPrompt?: () => void;
  onExploreModeChange: (isActive: boolean) => void;
  onPointerLockChange: (isLocked: boolean) => void;
  onMonitorViewportChange: (rect: MonitorViewportRect | null) => void;
  onMonitorPowerChange?: (state: MonitorPowerState, bootStartedAtMs: number | null) => void;
  onOpenDesktopApp: (appId: DesktopAppId) => void;
  onSectionChange: (section: 'about' | 'works' | null) => void;
  onBookPageChange?: (state: BookPageState) => void;
  onAboutHudReadyChange?: (ready: boolean) => void;
  onSelectCertificate: (cert: CertificatePreviewItem, allCerts: CertificatePreviewItem[]) => void;
  onWebGLError?: (reason: string | null) => void;
  onPerfUpdate?: (metrics: PerfMetrics) => void;
}

export interface DesktopIconPos {
  x: number;
  y: number;
}

export interface DesktopSyncedState {
  activeAppId: DesktopAppId | null;
  openApps: DesktopAppId[];
  minimized: boolean;
  maximized: boolean;
  winPos: { x: number; y: number };
  iconPositions: Record<DesktopAppId, DesktopIconPos>;
}

export interface BedroomSceneHandle {
  focusAboutBook: () => void;
  focusWorksDesktop: () => void;
  turnBookPage: (direction: 'next' | 'prev') => boolean;
  setActiveDesktopApp: (appId: DesktopAppId | null) => void;
  syncDesktopState: (state: DesktopSyncedState) => void;
  setPhoneContactsOpen: (isOpen: boolean) => void;
  isPhoneContactsOpen: () => boolean;
  showPhoneToast: (message: string) => void;
  setExploreMode: (enable: boolean, skipReturnFly?: boolean) => void;
  setExploreMoveInput: (right: number, forward: number) => void;
  toggleExploreFreeLook: () => void;
  isExploreMode: () => boolean;
  setOccluded: (occluded: boolean) => void;
  notifyRevealComplete?: () => void;
  resetCamera: () => void;
}

export interface MeshNormalEntry {
  mesh: THREE.Mesh;
  isArray: boolean;
  litMats: THREE.Material[];
  normalMats: THREE.Material[];
  visibilityRoot?: THREE.Object3D;
}
