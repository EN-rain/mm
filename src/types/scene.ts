import type * as THREE from 'three';

export type NavSection = 'about' | 'works' | 'contacts' | 'explore';

export interface SceneCallbacks {
  onProgress: (pct: number, label: string) => void;
  onLoaded: () => void;
  onPhoneOpenChange: (isOpen: boolean) => void;
  onExploreModeChange: (isActive: boolean) => void;
  onPointerLockChange: (isLocked: boolean) => void;
}

export interface BedroomSceneHandle {
  focusAboutBook: () => void;
  focusWorksDesktop: () => void;
  setPhoneContactsOpen: (isOpen: boolean) => void;
  isPhoneContactsOpen: () => boolean;
  setExploreMode: (enable: boolean, skipReturnFly?: boolean) => void;
  isExploreMode: () => boolean;
  resetCamera: () => void;
}

export interface MeshNormalEntry {
  mesh: THREE.Mesh;
  isArray: boolean;
  litMats: THREE.Material[];
  normalMats: THREE.Material[];
}
