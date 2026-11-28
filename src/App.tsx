import { useCallback, useEffect, useRef, useState } from 'react';
import { BedroomCanvas } from './components/BedroomCanvas';
import { LoaderOverlay } from './components/LoaderOverlay';
import { HudNav } from './components/HudNav';
import { ExploreCrosshair } from './components/ExploreCrosshair';
import { ContactsModal } from './components/ContactsModal';
import { CertificateLightboxModal } from './components/CertificateLightboxModal';
import { DesktopMonitorOverlay } from './components/DesktopMonitorOverlay';
import type { DesktopAppId } from './components/desktop/types';
import type {
  BedroomSceneHandle,
  CertificatePreviewItem,
  DesktopSyncedState,
  MonitorViewportRect,
  NavSection,
} from './types/scene';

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
  const [certPreview, setCertPreview] = useState<{
    certs: CertificatePreviewItem[];
    index: number;
  } | null>(null);

  const [monitorRect, setMonitorRect] = useState<MonitorViewportRect | null>(null);
  const [activeDesktopApp, setActiveDesktopApp] = useState<DesktopAppId | null>(null);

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

  const handleMonitorViewportChange = useCallback((rect: MonitorViewportRect | null) => {
    setMonitorRect(rect);
  }, []);

  const handleSectionChange = useCallback((section: 'about' | 'works' | null) => {
    setActiveSection(section);
    if (section !== 'about') {
      setCertPreview(null);
    }
  }, []);

  const handleSelectCertificate = useCallback(
    (cert: CertificatePreviewItem, allCerts: CertificatePreviewItem[]) => {
      const idx = allCerts.findIndex((c) => c.id === cert.id);
      setCertPreview({
        certs: allCerts,
        index: idx >= 0 ? idx : 0,
      });
    },
    [],
  );

  const handleOpenDesktopApp = useCallback((appId: DesktopAppId) => {
    setActiveSection('works');
    setActiveDesktopApp(appId);
  }, []);

  const handleSyncDesktopState = useCallback((state: DesktopSyncedState) => {
    sceneRef.current?.syncDesktopState(state);
  }, []);

  const handleExitMonitor = useCallback(() => {
    const scene = sceneRef.current;
    if (scene && !scene.isExploreMode()) {
      scene.resetCamera();
    }
    setActiveSection(null);
  }, []);

  const handleSelectNav = useCallback(
    (section: NavSection) => {
      const scene = sceneRef.current;
      if (!scene) return;

      setContactsModalOpen(false);
      setCertPreview(null);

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
        return;
      }

      if (section === 'explore') {
        const willExplore = !scene.isExploreMode();
        scene.setExploreMode(willExplore, false);
        setActiveSection(null);
      }
    },
    [],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase() || '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      if (e.key === 'Escape') {
        if (certPreview !== null) {
          setCertPreview(null);
          return;
        }
        setContactsModalOpen(false);
        const scene = sceneRef.current;
        if (scene?.isPhoneContactsOpen()) {
          scene.setPhoneContactsOpen(false);
          return;
        }
        if (activeDesktopApp !== null) {
          setActiveDesktopApp(null);
          return;
        }
        if (activeSection === 'works' || activeSection === 'about') {
          scene?.resetCamera();
          setActiveSection(null);
        }
      } else if (e.key === 'r' || e.key === 'R') {
        const scene = sceneRef.current;
        if (scene && !scene.isExploreMode()) {
          setCertPreview(null);
          setActiveDesktopApp(null);
          scene.resetCamera();
          setActiveSection(null);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeSection, activeDesktopApp, certPreview]);

  useEffect(() => {
    sceneRef.current?.setActiveDesktopApp(activeDesktopApp);
  }, [activeDesktopApp]);

  return (
    <main className="relative h-full w-full overflow-hidden bg-[#f6d8e2]">
      <BedroomCanvas
        ref={sceneRef}
        onProgress={handleProgress}
        onLoaded={handleLoaded}
        onPhoneOpenChange={handlePhoneOpenChange}
        onExploreModeChange={handleExploreModeChange}
        onPointerLockChange={handlePointerLockChange}
        onMonitorViewportChange={handleMonitorViewportChange}
        onOpenDesktopApp={handleOpenDesktopApp}
        onSectionChange={handleSectionChange}
        onSelectCertificate={handleSelectCertificate}
      />

      <DesktopMonitorOverlay
        rect={monitorRect}
        activeAppId={activeDesktopApp}
        visible={monitorRect !== null && !isPhoneOpen && !isExploreActive}
        onSelectApp={setActiveDesktopApp}
        onSyncDesktopState={handleSyncDesktopState}
        onExitMonitor={handleExitMonitor}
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

      <CertificateLightboxModal
        certs={certPreview?.certs ?? []}
        activeIndex={certPreview?.index ?? 0}
        open={certPreview !== null}
        onChangeIndex={(index) =>
          setCertPreview((prev) => (prev ? { ...prev, index } : prev))
        }
        onClose={() => setCertPreview(null)}
      />
    </main>
  );
}

export default App;
