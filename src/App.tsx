import { useCallback, useEffect, useRef, useState } from 'react';
import { BedroomCanvas } from './components/BedroomCanvas';
import { LoaderOverlay } from './components/LoaderOverlay';
import { HudNav } from './components/HudNav';
import { ExploreCrosshair } from './components/ExploreCrosshair';
import { ContactsModal } from './components/ContactsModal';
import type { BedroomSceneHandle, NavSection } from './types/scene';

export function App() {
  const sceneRef = useRef<BedroomSceneHandle | null>(null);

  const [loadProgress, setLoadProgress] = useState(12);
  const [loadStatus, setLoadStatus] = useState('Loading scene...');
  const [isLoaded, setIsLoaded] = useState(false);

  const [activeSection, setActiveSection] = useState<'about' | 'works' | null>(null);
  const [isPhoneOpen, setIsPhoneOpen] = useState(false);
  const [isExploreActive, setIsExploreActive] = useState(false);
  const [isPointerLocked, setIsPointerLocked] = useState(false);
  const [contactsModalOpen, setContactsModalOpen] = useState(false);

  const handleProgress = useCallback((pct: number, label: string) => {
    setLoadProgress(pct);
    setLoadStatus(label);
  }, []);

  const handleLoaded = useCallback(() => {
    setIsLoaded(true);
  }, []);

  const handlePhoneOpenChange = useCallback((open: boolean) => {
    setIsPhoneOpen(open);
  }, []);

  const handleExploreModeChange = useCallback((active: boolean) => {
    setIsExploreActive(active);
    if (active) {
      setActiveSection(null);
    }
  }, []);

  const handlePointerLockChange = useCallback((locked: boolean) => {
    setIsPointerLocked(locked);
  }, []);

  const handleSelectNav = useCallback((section: NavSection) => {
    const scene = sceneRef.current;
    if (!scene) return;

    setContactsModalOpen(false);

    if (section === 'about') {
      if (scene.isExploreMode()) scene.setExploreMode(false, true);
      scene.setPhoneContactsOpen(false);
      setActiveSection('about');
      scene.focusAboutBook();
      return;
    }

    if (section === 'works') {
      if (scene.isExploreMode()) scene.setExploreMode(false, true);
      scene.setPhoneContactsOpen(false);
      setActiveSection('works');
      scene.focusWorksDesktop();
      return;
    }

    if (section === 'contacts') {
      const willOpen = !scene.isPhoneContactsOpen();
      scene.setPhoneContactsOpen(willOpen);
      setActiveSection(null);
      return;
    }

    if (section === 'explore') {
      const willExplore = !scene.isExploreMode();
      scene.setExploreMode(willExplore, false);
      setActiveSection(null);
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase() || '';
      if (tag === 'input' || tag === 'textarea') return;

      if (e.key === 'Escape') {
        setContactsModalOpen(false);
        const scene = sceneRef.current;
        if (scene?.isPhoneContactsOpen()) {
          scene.setPhoneContactsOpen(false);
        }
      } else if (e.key === 'r' || e.key === 'R') {
        const scene = sceneRef.current;
        if (scene && !scene.isExploreMode()) {
          scene.resetCamera();
          setActiveSection(null);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <main className="relative h-full w-full overflow-hidden bg-[#f6d8e2]">
      <BedroomCanvas
        ref={sceneRef}
        onProgress={handleProgress}
        onLoaded={handleLoaded}
        onPhoneOpenChange={handlePhoneOpenChange}
        onExploreModeChange={handleExploreModeChange}
        onPointerLockChange={handlePointerLockChange}
      />

      <LoaderOverlay
        progress={loadProgress}
        status={loadStatus}
        hidden={isLoaded}
      />

      <HudNav
        activeSection={activeSection}
        isPhoneOpen={isPhoneOpen}
        isExploreActive={isExploreActive}
        onSelect={handleSelectNav}
      />

      <ExploreCrosshair visible={isExploreActive && isPointerLocked} />

      <ContactsModal
        open={contactsModalOpen}
        onClose={() => setContactsModalOpen(false)}
      />
    </main>
  );
}

export default App;
