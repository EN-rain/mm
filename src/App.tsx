import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { BedroomCanvas } from './components/BedroomCanvas';
import { LoaderOverlay } from './components/LoaderOverlay';
import { HudNav } from './components/HudNav';
import { ExploreCrosshair } from './components/ExploreCrosshair';
import { PerfHud } from './components/PerfHud';
import { VisitorCounterHud } from './components/VisitorCounterHud';
import { useIsMobileViewport } from './hooks/useIsMobileViewport';
import { isLandscapeGameApp, type DesktopAppId } from './components/desktop/types';

const loadDesktopMonitorOverlay = () => import('./components/DesktopMonitorOverlay');
const loadMobileProjectPage = () => import('./components/MobileProjectPage');
const loadMobileExploreJoystick = () => import('./components/MobileExploreJoystick');
const DesktopMonitorOverlay = lazy(() =>
  loadDesktopMonitorOverlay().then((m) => ({ default: m.DesktopMonitorOverlay })),
);
const MobileProjectPage = lazy(() =>
  loadMobileProjectPage().then((m) => ({ default: m.MobileProjectPage })),
);
const ContactsModal = lazy(() =>
  import('./components/ContactsModal').then((m) => ({ default: m.ContactsModal })),
);
const CertificateLightboxModal = lazy(() =>
  import('./components/CertificateLightboxModal').then((m) => ({
    default: m.CertificateLightboxModal,
  })),
);
const MobileExploreJoystick = lazy(() =>
  loadMobileExploreJoystick().then((m) => ({
    default: m.MobileExploreJoystick,
  })),
);
import { bedroomAudio } from './scene/bedroomAudio';
import type {
  BedroomSceneHandle,
  CertificatePreviewItem,
  DesktopSyncedState,
  MonitorPowerState,
  MonitorViewportRect,
  NavSection,
  PerfMetrics,
} from './types/scene';

export function App() {
  const sceneRef = useRef<BedroomSceneHandle | null>(null);
  const isMobile = useIsMobileViewport();

  const [loadProgress, setLoadProgress] = useState(0);
  const [loadStatus, setLoadStatus] = useState('Preparing 3D assets...');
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
  const [pcPowerState, setPcPowerState] = useState<MonitorPowerState>('off');
  const [pcBootStartedAt, setPcBootStartedAt] = useState<number | null>(null);
  const [activeDesktopApp, setActiveDesktopApp] = useState<DesktopAppId | null>(null);
  const [hasEnteredWorks, setHasEnteredWorks] = useState(false);
  const [hasOpenedMobileProject, setHasOpenedMobileProject] = useState(false);
  const [perfMetrics, setPerfMetrics] = useState<PerfMetrics>({
    fps: 60,
    cpu: 0,
    frameMs: 16.7,
  });

  // Idle-prefetch Works overlay and Explore joystick chunks after the 3D scene finishes loading
  useEffect(() => {
    if (!isLoaded) return;
    const prefetch = () => {
      if (isMobile) {
        void loadMobileProjectPage();
        void loadMobileExploreJoystick();
      } else {
        void loadDesktopMonitorOverlay();
      }
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(prefetch, { timeout: 2500 });
      return () => w.cancelIdleCallback?.(id);
    }
    const id = window.setTimeout(prefetch, 1200);
    return () => window.clearTimeout(id);
  }, [isLoaded, isMobile]);

  useEffect(() => {
    if (activeSection === 'works' || monitorRect !== null) {
      setHasEnteredWorks(true);
    }
  }, [activeSection, monitorRect]);

  useEffect(() => {
    if (isMobile && activeDesktopApp !== null) {
      setHasOpenedMobileProject(true);
    }
  }, [isMobile, activeDesktopApp]);

  const handleProgress = useCallback((pct: number, label: string) => {
    setLoadProgress(pct);
    setLoadStatus(label);
  }, []);

  const handleLoaded = useCallback(() => {
    setIsLoaded(true);
  }, []);

  const handlePhoneOpenChange = useCallback((open: boolean) => {
    setIsPhoneOpen(open);
    if (!open) {
      setContactsModalOpen(false);
    }
  }, []);

  const handleOpenLetterPrompt = useCallback(() => {
    setContactsModalOpen(true);
  }, []);

  const handleLetterSent = useCallback(() => {
    sceneRef.current?.showPhoneToast('Letter sent');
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

  const handleMonitorPowerChange = useCallback(
    (state: MonitorPowerState, bootStartedAtMs: number | null) => {
      setPcPowerState(state);
      setPcBootStartedAt(bootStartedAtMs);
    },
    [],
  );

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

  const handleExploreMove = useCallback((right: number, forward: number) => {
    sceneRef.current?.setExploreMoveInput(right, forward);
  }, []);

  const handleHome = useCallback(() => {
    const scene = sceneRef.current;
    setContactsModalOpen(false);
    setCertPreview(null);
    setActiveDesktopApp(null);
    setActiveSection(null);
    if (!scene) return;
    if (scene.isExploreMode()) scene.setExploreMode(false, true);
    if (scene.isPhoneContactsOpen()) scene.setPhoneContactsOpen(false);
    scene.resetCamera();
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
        if (isMobile) setActiveDesktopApp(null);
        setActiveSection('about');
        scene.focusAboutBook();
        return;
      }

      if (section === 'works') {
        if (scene.isExploreMode()) scene.setExploreMode(false, true);
        scene.setPhoneContactsOpen(false);
        if (isMobile) setActiveDesktopApp(null);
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
        scene.setPhoneContactsOpen(false);
        if (isMobile) setActiveDesktopApp(null);
        scene.setExploreMode(willExplore, false);
        setActiveSection(null);
      }
    },
    [isMobile],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && contactsModalOpen) {
        setContactsModalOpen(false);
        return;
      }

      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName?.toLowerCase() || '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || targetEl?.isContentEditable) {
        return;
      }

      if (e.key === 'Escape') {
        if (certPreview !== null) {
          setCertPreview(null);
          return;
        }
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
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const isTypingInTypeDuel =
        activeDesktopApp === 'typeduel' &&
        activeSection === 'works' &&
        document.querySelector('[data-app-view="demo"]') !== null;
      if (isTypingInTypeDuel) return;

      if (e.key === 'm' || e.key === 'M') {
        if (!e.repeat) {
          e.preventDefault();
          bedroomAudio.toggleMute();
        }
        return;
      }

      if (e.key === 'r' || e.key === 'R') {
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
  }, [activeSection, activeDesktopApp, certPreview, contactsModalOpen]);

  useEffect(() => {
    return bedroomAudio.initAutoStart();
  }, []);

  useEffect(() => {
    sceneRef.current?.setActiveDesktopApp(isMobile ? null : activeDesktopApp);
    bedroomAudio.setDucked(
      activeDesktopApp === 'chemquest' || activeDesktopApp === 'typeduel',
    );
  }, [activeDesktopApp, isMobile]);

  const showMobileProjectPage =
    isMobile &&
    activeDesktopApp !== null &&
    activeSection === 'works' &&
    !isPhoneOpen &&
    !isExploreActive;

  const canRotateToLandscape =
    (isExploreActive && !isPhoneOpen) ||
    (showMobileProjectPage && isLandscapeGameApp(activeDesktopApp));

  // Lock orientation to portrait everywhere except Explore mode and the 2 landscape games (no warning overlay on other parts)
  useEffect(() => {
    if (!isMobile || typeof screen === 'undefined' || !screen.orientation) return;
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
      unlock?: () => void;
    };
    if (canRotateToLandscape) {
      try {
        orientation.unlock?.();
      } catch {
        // Ignore browsers that restrict orientation unlock
      }
    } else if (typeof orientation.lock === 'function') {
      orientation.lock('portrait').catch(() => {
        // Ignore browsers that disallow orientation.lock outside fullscreen/PWA
      });
    }
  }, [isMobile, canRotateToLandscape]);

  const hasAppliedInitialRouteRef = useRef(false);

  // Open /about or /works directly when visited via sitemap or deep link
  useEffect(() => {
    if (!isLoaded || hasAppliedInitialRouteRef.current) return;
    hasAppliedInitialRouteRef.current = true;
    const normalizedPath = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    if (normalizedPath === '/about') {
      handleSelectNav('about');
    } else if (normalizedPath === '/works') {
      handleSelectNav('works');
    }
  }, [isLoaded, handleSelectNav]);

  useEffect(() => {
    const baseTitle = 'Edrian Nieves – Interactive 3D WebGL & Three.js Portfolio';
    let targetPath = '/';
    if (isExploreActive) {
      document.title = `Explore 3D Room | ${baseTitle}`;
    } else if (activeSection === 'about') {
      document.title = `About Diary | ${baseTitle}`;
      targetPath = '/about';
    } else if (activeSection === 'works') {
      document.title = `Works & Playable Desktop | ${baseTitle}`;
      targetPath = '/works';
    } else if (isPhoneOpen) {
      document.title = `Contacts | ${baseTitle}`;
    } else {
      document.title = baseTitle;
    }

    if (hasAppliedInitialRouteRef.current && window.location.pathname !== targetPath) {
      try {
        window.history.replaceState(null, '', targetPath);
      } catch {
        // Ignore history restrictions in sandboxed iframes
      }
    }

    const canonicalHref = `https://en-rain.tech${targetPath}`;
    const canonicalEl = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonicalEl) canonicalEl.href = canonicalHref;
    const ogUrlEl = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
    if (ogUrlEl) ogUrlEl.content = canonicalHref;
  }, [activeSection, isExploreActive, isPhoneOpen]);

  return (
    <main className="relative h-full w-full overflow-hidden bg-[#f6d8e2]">
      <header className="sr-only">
        <h1>Edrian C. Nieves — Interactive 3D WebGL &amp; Three.js Developer Portfolio</h1>
        <p>
          Explore an interactive 3D stylized anime bedroom built with React, TypeScript, Three.js,
          and WebGL2—an award-inspired creative developer showcase featuring cel-shaded ink
          outlines, baked global illumination, a rigged hardcover About diary, real-time planar
          mirrors, first-person 3D room exploration, and a playable virtual desktop OS featuring
          Pocket Trades, StudentFlow, ChemQuest, Auvrynt, TypeDuel, and Tsuki AI.
        </p>
      </header>

      <BedroomCanvas
        ref={sceneRef}
        onProgress={handleProgress}
        onLoaded={handleLoaded}
        onPhoneOpenChange={handlePhoneOpenChange}
        onOpenLetterPrompt={handleOpenLetterPrompt}
        onExploreModeChange={handleExploreModeChange}
        onPointerLockChange={handlePointerLockChange}
        onMonitorViewportChange={handleMonitorViewportChange}
        onMonitorPowerChange={handleMonitorPowerChange}
        onOpenDesktopApp={handleOpenDesktopApp}
        onSectionChange={handleSectionChange}
        onSelectCertificate={handleSelectCertificate}
        onPerfUpdate={setPerfMetrics}
      />

      {hasEnteredWorks && (
        <Suspense fallback={null}>
          <DesktopMonitorOverlay
            rect={monitorRect}
            activeAppId={activeDesktopApp}
            isMobile={isMobile}
            pcPowerState={pcPowerState}
            pcBootStartedAt={pcBootStartedAt}
            visible={monitorRect !== null && !isPhoneOpen && !isExploreActive && !showMobileProjectPage}
            onSelectApp={setActiveDesktopApp}
            onSyncDesktopState={handleSyncDesktopState}
            onExitMonitor={handleExitMonitor}
          />
        </Suspense>
      )}

      {isMobile && hasOpenedMobileProject && (
        <Suspense fallback={null}>
          <MobileProjectPage
            appId={showMobileProjectPage ? activeDesktopApp : null}
            onClose={() => setActiveDesktopApp(null)}
          />
        </Suspense>
      )}

      <LoaderOverlay
        progress={loadProgress}
        status={loadStatus}
        hidden={isLoaded}
      />

      <HudNav
        activeSection={activeSection}
        isPhoneOpen={isPhoneOpen}
        isExploreActive={isExploreActive}
        hideMobileUtilities={showMobileProjectPage}
        onSelect={handleSelectNav}
        onHome={handleHome}
      />

      <VisitorCounterHud
        visible={isLoaded && !showMobileProjectPage && !(isMobile && isExploreActive && !isPhoneOpen)}
      />

      <PerfHud metrics={perfMetrics} visible={isLoaded && !showMobileProjectPage} />

      {isMobile && isExploreActive && !isPhoneOpen && (
        <Suspense fallback={null}>
          <MobileExploreJoystick onMove={handleExploreMove} />
        </Suspense>
      )}

      <ExploreCrosshair visible={isExploreActive && isPointerLocked} />

      {contactsModalOpen && (
        <Suspense fallback={null}>
          <ContactsModal
            open={contactsModalOpen}
            onClose={() => setContactsModalOpen(false)}
            onLetterSent={handleLetterSent}
          />
        </Suspense>
      )}

      {certPreview !== null && (
        <Suspense fallback={null}>
          <CertificateLightboxModal
            certs={certPreview?.certs ?? []}
            activeIndex={certPreview?.index ?? 0}
            open={certPreview !== null}
            onChangeIndex={(index) =>
              setCertPreview((prev) => (prev ? { ...prev, index } : prev))
            }
            onClose={() => setCertPreview(null)}
          />
        </Suspense>
      )}
    </main>
  );
}

export default App;
