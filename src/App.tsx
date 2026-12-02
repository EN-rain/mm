import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LoaderOverlay } from './components/LoaderOverlay';
import { HudNav } from './components/HudNav';
import { AboutBookNavHud } from './components/AboutBookNavHud';
import { ExploreCrosshair } from './components/ExploreCrosshair';
import { ExploreWasdHud } from './components/ExploreWasdHud';
import { PerfHud } from './components/PerfHud';
import { VisitorCounterHud } from './components/VisitorCounterHud';
import { useIsMobileViewport } from './hooks/useIsMobileViewport';
import { DESKTOP_APPS, isLandscapeGameApp, type DesktopAppId } from './components/desktop/types';
import { APP_HOME_CONTENT } from './components/desktop/appHomeData';
import { retryDynamicImport } from './utils/chunkRecovery';
import { applySeoToDocument } from './seo/headManager';
import {
  getProjectRoutePath,
  getSeoRouteForState,
  parseProjectIdFromPath,
} from './seo/routes';

const loadBedroomCanvas = () => retryDynamicImport(() => import('./components/BedroomCanvas'));
const BedroomCanvas = lazy(() =>
  loadBedroomCanvas().then((m) => ({ default: m.BedroomCanvas })),
);
const loadDesktopMonitorOverlay = () =>
  retryDynamicImport(() => import('./components/DesktopMonitorOverlay'));
const loadMobileProjectPage = () =>
  retryDynamicImport(() => import('./components/MobileProjectPage'));
const loadMobileExploreJoystick = () =>
  retryDynamicImport(() => import('./components/MobileExploreJoystick'));
const DesktopMonitorOverlay = lazy(() =>
  loadDesktopMonitorOverlay().then((m) => ({ default: m.DesktopMonitorOverlay })),
);
const MobileProjectPage = lazy(() =>
  loadMobileProjectPage().then((m) => ({ default: m.MobileProjectPage })),
);
const ContactsModal = lazy(() =>
  retryDynamicImport(() => import('./components/ContactsModal')).then((m) => ({
    default: m.ContactsModal,
  })),
);
const CertificateLightboxModal = lazy(() =>
  retryDynamicImport(() => import('./components/CertificateLightboxModal')).then((m) => ({
    default: m.CertificateLightboxModal,
  })),
);
const MobileExploreJoystick = lazy(() =>
  loadMobileExploreJoystick().then((m) => ({
    default: m.MobileExploreJoystick,
  })),
);
import { bedroomAudio } from './scene/bedroomAudio';
import { isBookPageStateEqual } from './scene/navGuards';
import type {
  BedroomSceneHandle,
  BookPageState,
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

  const [mountScene, setMountScene] = useState(false);
  const [loadProgress, setLoadProgress] = useState(0);
  const [loadStatus, setLoadStatus] = useState('Preparing 3D assets...');
  const [isLoaded, setIsLoaded] = useState(false);

  const targetLoadProgressRef = useRef(0);
  const targetLoadStatusRef = useRef('Preparing 3D assets...');
  const displayedLoadProgressRef = useRef(0);
  const committedLoadIntRef = useRef(0);
  const committedLoadStatusRef = useRef('Preparing 3D assets...');
  const loadedPendingRef = useRef(false);
  const sceneMountedRef = useRef(false);

  // Frame-budgeted loading effect: paints the initial blush loader on frame 0,
  // mounts the lazy 3D WebGL chunk on frame 1, and steps the 00% counter within a strict
  // per-frame CPU budget at native display refresh rate (60Hz / 120Hz / 144Hz / 240Hz+).
  useEffect(() => {
    if (isLoaded) return;

    let cancelled = false;
    let rafId = 0;
    let lastFrameTs = performance.now();
    let lastStatusCommitTs = lastFrameTs;
    const FRAME_BUDGET_MS = 6;

    const tickProgress = (now: number) => {
      if (cancelled) return;
      const frameStartMs = performance.now();

      if (!sceneMountedRef.current) {
        sceneMountedRef.current = true;
        setMountScene(true);
      }

      const elapsedMs = Math.max(0, now - lastFrameTs);
      lastFrameTs = now;
      const dtSec = Math.min(0.05, Math.max(0.001, elapsedMs / 1000));

      const target = loadedPendingRef.current ? 100 : targetLoadProgressRef.current;
      const current = displayedLoadProgressRef.current;
      const gap = Math.max(0, target - current);

      let nextFloat = current;
      if (gap > 0) {
        const rate = loadedPendingRef.current ? 24 : 11;
        const expStep = gap * (1 - Math.exp(-rate * dtSec));
        const minRatePerSec = loadedPendingRef.current ? 190 : 26;
        const step = Math.min(gap, Math.max(expStep, dtSec * minRatePerSec));
        nextFloat = current + step;
        if (target >= 100 && 100 - nextFloat < 0.35) {
          nextFloat = 100;
        }
        displayedLoadProgressRef.current = nextFloat;
      }

      const nextInt = Math.max(0, Math.min(100, Math.floor(nextFloat)));
      const nextStatus = targetLoadStatusRef.current;
      const progressChanged = nextInt !== committedLoadIntRef.current;
      const statusChanged = nextStatus !== committedLoadStatusRef.current;

      const sinceStatusCommitMs = now - lastStatusCommitTs;
      const withinBudget = performance.now() - frameStartMs < FRAME_BUDGET_MS;

      if (withinBudget && (progressChanged || statusChanged)) {
        if (progressChanged) {
          committedLoadIntRef.current = nextInt;
          setLoadProgress(nextInt);
        }
        if (statusChanged && (progressChanged || sinceStatusCommitMs >= 120)) {
          committedLoadStatusRef.current = nextStatus;
          setLoadStatus(nextStatus);
          lastStatusCommitTs = now;
        }
      }

      if (loadedPendingRef.current && committedLoadIntRef.current >= 100) {
        setIsLoaded(true);
        return;
      }

      rafId = window.requestAnimationFrame(tickProgress);
    };

    rafId = window.requestAnimationFrame(tickProgress);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [isLoaded]);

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
  const [isRevealComplete, setIsRevealComplete] = useState(false);
  const [bookPageState, setBookPageState] = useState<BookPageState>({ page: 0, totalPages: 6 });
  const [isAboutHudReady, setIsAboutHudReady] = useState(false);
  const perfListenersRef = useRef(new Set<(metrics: PerfMetrics) => void>());
  const latestPerfRef = useRef<PerfMetrics>({ fps: 60, cpu: 0, frameMs: 16.7 });
  const handlePerfUpdate = useCallback((metrics: PerfMetrics) => {
    latestPerfRef.current = metrics;
    perfListenersRef.current.forEach((listener) => listener(metrics));
  }, []);
  const subscribePerf = useCallback((listener: (metrics: PerfMetrics) => void) => {
    perfListenersRef.current.add(listener);
    listener(latestPerfRef.current);
    return () => {
      perfListenersRef.current.delete(listener);
    };
  }, []);

  // Idle-prefetch and pre-mount Works overlay / Explore joystick cleanly AFTER the intro
  // reveal finishes AND the user first interacts, avoiding off-screen JS/image work during initial load.
  useEffect(() => {
    if (!isLoaded || !isRevealComplete) return;
    let cancelled = false;
    let triggered = false;
    let delayId = 0;
    let idleId = 0;
    let mountTimerId = 0;
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    const scheduleMount = () => {
      if (cancelled) return;
      if (typeof w.requestIdleCallback === 'function') {
        idleId = w.requestIdleCallback(() => {
          if (!cancelled) setHasEnteredWorks(true);
        }, { timeout: 900 });
      } else {
        mountTimerId = window.setTimeout(() => {
          if (!cancelled) setHasEnteredWorks(true);
        }, 150);
      }
    };

    const prefetch = () => {
      if (cancelled) return;
      if (isMobile) {
        void loadMobileProjectPage();
        void loadMobileExploreJoystick();
      } else {
        void loadDesktopMonitorOverlay().then(async (mod) => {
          if (cancelled) return;
          if (mod.prewarmDesktopOverlayAssets) {
            await mod.prewarmDesktopOverlayAssets();
          }
          scheduleMount();
        });
      }
    };

    const removeListeners = () => {
      window.removeEventListener('pointerdown', onFirstInteraction);
      window.removeEventListener('keydown', onFirstInteraction);
      window.removeEventListener('touchstart', onFirstInteraction);
    };

    const onFirstInteraction = () => {
      if (cancelled || triggered) return;
      triggered = true;
      removeListeners();
      delayId = window.setTimeout(() => {
        if (cancelled) return;
        if (typeof w.requestIdleCallback === 'function') {
          idleId = w.requestIdleCallback(prefetch, { timeout: 900 });
        } else {
          prefetch();
        }
      }, 450);
    };

    window.addEventListener('pointerdown', onFirstInteraction, { passive: true, once: true });
    window.addEventListener('keydown', onFirstInteraction, { passive: true, once: true });
    window.addEventListener('touchstart', onFirstInteraction, { passive: true, once: true });

    return () => {
      cancelled = true;
      removeListeners();
      window.clearTimeout(delayId);
      window.clearTimeout(mountTimerId);
      if (idleId !== 0) w.cancelIdleCallback?.(idleId);
    };
  }, [isLoaded, isRevealComplete, isMobile]);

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
    const clampedPct = Math.max(0, Math.min(100, pct));
    if (clampedPct > targetLoadProgressRef.current) {
      targetLoadProgressRef.current = clampedPct;
    }
    targetLoadStatusRef.current = label;
  }, []);

  const handleLoaded = useCallback(() => {
    targetLoadProgressRef.current = 100;
    targetLoadStatusRef.current = 'Ready';
    loadedPendingRef.current = true;
  }, []);

  const handleRevealComplete = useCallback(() => {
    setIsRevealComplete(true);
    sceneRef.current?.notifyRevealComplete?.();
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

  const handleBookPageChange = useCallback((nextState: BookPageState) => {
    setBookPageState((prev) => (isBookPageStateEqual(prev, nextState) ? prev : nextState));
  }, []);

  const handleAboutHudReadyChange = useCallback((ready: boolean) => {
    setIsAboutHudReady(ready);
  }, []);

  const handleTurnBookPage = useCallback((direction: 'prev' | 'next') => {
    sceneRef.current?.turnBookPage(direction);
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

  const handleToggleExploreFreeLook = useCallback(() => {
    sceneRef.current?.toggleExploreFreeLook();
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
        if (scene.isPhoneContactsOpen()) scene.setPhoneContactsOpen(false);
        if (isMobile) setActiveDesktopApp(null);
        setActiveSection('about');
        scene.focusAboutBook();
        return;
      }

      if (section === 'works') {
        if (scene.isExploreMode()) scene.setExploreMode(false, true);
        if (scene.isPhoneContactsOpen()) scene.setPhoneContactsOpen(false);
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
        if (scene.isPhoneContactsOpen()) scene.setPhoneContactsOpen(false);
        if (isMobile) setActiveDesktopApp(null);
        scene.setExploreMode(willExplore, false);
        setActiveSection(null);
      }
    },
    [isMobile],
  );

  const keyNavStateRef = useRef({
    activeSection,
    activeDesktopApp,
    certPreview,
    contactsModalOpen,
  });
  keyNavStateRef.current = {
    activeSection,
    activeDesktopApp,
    certPreview,
    contactsModalOpen,
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const st = keyNavStateRef.current;
      if (e.key === 'Escape' && st.contactsModalOpen) {
        setContactsModalOpen(false);
        return;
      }

      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName?.toLowerCase() || '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || targetEl?.isContentEditable) {
        return;
      }

      if (e.key === 'Escape') {
        if (st.certPreview !== null) {
          setCertPreview(null);
          return;
        }
        const scene = sceneRef.current;
        if (scene?.isPhoneContactsOpen()) {
          scene.setPhoneContactsOpen(false);
          return;
        }
        if (st.activeDesktopApp !== null) {
          setActiveDesktopApp(null);
          return;
        }
        if (st.activeSection === 'works' || st.activeSection === 'about') {
          scene?.resetCamera();
          setActiveSection(null);
        }
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const isTypingInTypeDuel =
        st.activeDesktopApp === 'typeduel' &&
        st.activeSection === 'works' &&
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
  }, []);

  useEffect(() => {
    return bedroomAudio.initAutoStart();
  }, []);

  useEffect(() => {
    if (!isLoaded) return;
    return bedroomAudio.notifySceneVisible();
  }, [isLoaded]);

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

  // Open /about, /works, or /works/:appId directly when visited via sitemap, social share, or deep link
  useEffect(() => {
    if (!isLoaded || hasAppliedInitialRouteRef.current) return;
    hasAppliedInitialRouteRef.current = true;
    const normalizedPath = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    if (normalizedPath === '/about') {
      handleSelectNav('about');
      return;
    }
    const projectId = parseProjectIdFromPath(normalizedPath);
    if (projectId) {
      handleSelectNav('works');
      setActiveDesktopApp(projectId);
      return;
    }
    if (normalizedPath === '/works') {
      handleSelectNav('works');
      return;
    }
    // Default route ("/"): remain in default overview camera with no active nav buttons
  }, [isLoaded, handleSelectNav]);

  useEffect(() => {
    const syncSeo = () => {
      const baseTitle = 'Edrian Nieves – Interactive 3D WebGL & Three.js Portfolio';
      const route = getSeoRouteForState({ activeSection, activeDesktopApp });

      let titleOverride: string | undefined;
      if (isExploreActive) {
        titleOverride = `Explore 3D Room | ${baseTitle}`;
      } else if (isPhoneOpen) {
        titleOverride = `Contacts | ${baseTitle}`;
      }

      if (hasAppliedInitialRouteRef.current && window.location.pathname !== route.path) {
        try {
          window.history.replaceState(null, '', route.path);
        } catch {
          // Ignore history restrictions in sandboxed iframes
        }
      }

      applySeoToDocument(route, titleOverride ? { title: titleOverride } : undefined);
    };

    if (!hasAppliedInitialRouteRef.current) {
      syncSeo();
      return;
    }

    // Defer document <head> / JSON-LD updates past camera fly transitions so nav never stutters
    const timerId = window.setTimeout(syncSeo, 1100);
    return () => window.clearTimeout(timerId);
  }, [activeSection, activeDesktopApp, isExploreActive, isPhoneOpen]);

  const exploreWasdSlot = useMemo(
    () => (
      <ExploreWasdHud
        visible={!isMobile}
        active={isExploreActive}
        freeLookActive={isPointerLocked}
        onMove={handleExploreMove}
        onToggleFreeLook={handleToggleExploreFreeLook}
      />
    ),
    [isMobile, isExploreActive, isPointerLocked, handleExploreMove, handleToggleExploreFreeLook],
  );

  return (
    <main className="relative h-full w-full overflow-hidden bg-[#f6d8e2]">
      <header className="sr-only">
        <h1>Edrian C. Nieves — Interactive 3D WebGL &amp; Three.js Developer Portfolio</h1>
        <p>
          Explore an interactive 3D stylized anime bedroom built with React, TypeScript, Three.js,
          and WebGL2 featuring cel-shaded ink outlines, baked global illumination, a rigged hardcover
          About diary, real-time planar mirrors, first-person 3D room exploration, and a playable
          virtual desktop OS showcasing Pocket Trades, StudentFlow, ChemQuest, Auvrynt, TypeDuel,
          and Tsuki AI.
        </p>
        <nav aria-label="Portfolio sections and featured projects">
          <a href="/about">About Edrian Nieves</a>
          <a href="/works">Works &amp; Playable Desktop</a>
          <ul>
            {DESKTOP_APPS.map((app) => (
              <li key={app.id}>
                <a href={getProjectRoutePath(app.id)}>
                  {app.name} — {APP_HOME_CONTENT[app.id].subtitle}
                </a>
                <p>{APP_HOME_CONTENT[app.id].overview}</p>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      {mountScene && (
        <Suspense fallback={null}>
          <BedroomCanvas
            ref={sceneRef}
            isLoading={!isLoaded}
            isRevealed={isRevealComplete}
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
            onBookPageChange={handleBookPageChange}
            onAboutHudReadyChange={handleAboutHudReadyChange}
            onSelectCertificate={handleSelectCertificate}
            onPerfUpdate={handlePerfUpdate}
            occluded={showMobileProjectPage}
          />
        </Suspense>
      )}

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
        onRevealComplete={handleRevealComplete}
      />

      <HudNav
        activeSection={activeSection}
        isPhoneOpen={isPhoneOpen}
        isExploreActive={isExploreActive}
        hideMobileUtilities={showMobileProjectPage}
        onSelect={handleSelectNav}
        onHome={handleHome}
      />

      {isLoaded && (
        <AboutBookNavHud
          visible={
            isAboutHudReady &&
            activeSection === 'about' &&
            !isExploreActive &&
            !isPhoneOpen &&
            !showMobileProjectPage &&
            certPreview === null &&
            bookPageState.page >= 1
          }
          page={bookPageState.page}
          totalPages={bookPageState.totalPages}
          onTurnPage={handleTurnBookPage}
        />
      )}

      <VisitorCounterHud
        visible={isLoaded && !showMobileProjectPage && !(isMobile && isExploreActive && !isPhoneOpen)}
        topSlot={exploreWasdSlot}
      />

      <PerfHud subscribe={subscribePerf} visible={isLoaded && !showMobileProjectPage} />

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
