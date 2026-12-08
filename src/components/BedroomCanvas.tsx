import { forwardRef, memo, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { BedroomSceneController } from '../scene/BedroomSceneController';
import { CONTACT_INFO } from '../config/contacts';
import { DESKTOP_WALLPAPER_URL } from '../scene/desktopLayout';
import type {
  BedroomSceneHandle,
  BookPageState,
  CertificatePreviewItem,
  DesktopSyncedState,
  MonitorPowerState,
  MonitorViewportRect,
  PerfMetrics,
  SceneCallbacks,
} from '../types/scene';
import { DESKTOP_APPS, type DesktopAppId } from './desktop/types';
import { STARTUP_PRELOAD_ASSETS } from '../scene/assetPreloader';
import { selectDeferredPrefetchEntries } from '../scene/postProcessMath';

const STARTUP_PRELOAD_URLS: ReadonlySet<string> = new Set(
  STARTUP_PRELOAD_ASSETS.map((asset) => asset.url),
);

export type ResourcePriorityTier = 'high' | 'medium' | 'low';

export interface ResourcePriorityEntry {
  href: string;
  as: 'image';
  priority: ResourcePriorityTier;
  fetchPriority: 'high' | 'auto' | 'low';
  category: 'desktop-os' | 'diary' | 'scene-texture';
  mimeType: string;
}

const PRIORITY_RANK: Record<ResourcePriorityTier, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

function inferImageMimeType(href: string): string {
  const path = href.split('?')[0].toLowerCase();
  if (path.endsWith('.svg')) return 'image/svg+xml';
  if (path.endsWith('.png')) return 'image/png';
  if (path.endsWith('.jpg') || path.endsWith('.jpeg')) return 'image/jpeg';
  return 'image/webp';
}

export const BEDROOM_RESOURCE_PRIORITY_MAP: readonly ResourcePriorityEntry[] = [
  // Critical Desktop OS UI elements & core scene backdrop
  {
    href: DESKTOP_WALLPAPER_URL,
    as: 'image',
    priority: 'high',
    fetchPriority: 'high',
    category: 'desktop-os',
    mimeType: 'image/webp',
  },
  {
    href: '/assets/window-scenery.webp?v=1',
    as: 'image',
    priority: 'high',
    fetchPriority: 'high',
    category: 'scene-texture',
    mimeType: 'image/webp',
  },
  ...DESKTOP_APPS.map((app) => ({
    href: app.iconSrc,
    as: 'image' as const,
    priority: 'high' as const,
    fetchPriority: 'high' as const,
    category: 'desktop-os' as const,
    mimeType: inferImageMimeType(app.iconSrc),
  })),
  // Diary covers, photos & featured certificate
  {
    href: '/assets/diary/about.webp',
    as: 'image',
    priority: 'high',
    fetchPriority: 'high',
    category: 'diary',
    mimeType: 'image/webp',
  },
  {
    href: '/assets/diary/graduation.webp',
    as: 'image',
    priority: 'high',
    fetchPriority: 'high',
    category: 'diary',
    mimeType: 'image/webp',
  },
  {
    href: '/assets/diary/internship.webp',
    as: 'image',
    priority: 'high',
    fetchPriority: 'high',
    category: 'diary',
    mimeType: 'image/webp',
  },
  {
    href: '/assets/certificates/cert-capstone-award.webp',
    as: 'image',
    priority: 'high',
    fetchPriority: 'high',
    category: 'diary',
    mimeType: 'image/webp',
  },
  // Secondary high-resolution props & gallery certificates
  {
    href: '/assets/raiden_sleeve_hd.webp?v=6',
    as: 'image',
    priority: 'medium',
    fetchPriority: 'auto',
    category: 'scene-texture',
    mimeType: 'image/webp',
  },
  {
    href: '/assets/certificates/cert-js-essentials.webp',
    as: 'image',
    priority: 'low',
    fetchPriority: 'low',
    category: 'diary',
    mimeType: 'image/webp',
  },
  {
    href: '/assets/certificates/cert-tesda-cybersecurity.webp',
    as: 'image',
    priority: 'low',
    fetchPriority: 'low',
    category: 'diary',
    mimeType: 'image/webp',
  },
  {
    href: '/assets/certificates/cert-java.webp',
    as: 'image',
    priority: 'low',
    fetchPriority: 'low',
    category: 'diary',
    mimeType: 'image/webp',
  },
  {
    href: '/assets/certificates/cert-coursera-1.webp',
    as: 'image',
    priority: 'low',
    fetchPriority: 'low',
    category: 'diary',
    mimeType: 'image/webp',
  },
  {
    href: '/assets/certificates/cert-coursera-2.webp',
    as: 'image',
    priority: 'low',
    fetchPriority: 'low',
    category: 'diary',
    mimeType: 'image/webp',
  },
];

function injectDeferredPrefetchLinks(
  entries: readonly ResourcePriorityEntry[],
): HTMLLinkElement[] {
  if (typeof document === 'undefined' || !document.head) return [];
  const existingHrefs = new Set<string>();
  const existingLinks = document.head.querySelectorAll<HTMLLinkElement>(
    'link[rel="prefetch"], link[rel="preload"]',
  );
  existingLinks.forEach((link) => {
    const rawHref = link.getAttribute('href');
    if (rawHref) existingHrefs.add(rawHref);
    if (link.href) existingHrefs.add(link.href);
  });

  const sorted = [...entries].sort(
    (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority],
  );
  const injected: HTMLLinkElement[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const entry = sorted[i];
    const resolvedHref = new URL(entry.href, window.location.origin).href;
    if (existingHrefs.has(entry.href) || existingHrefs.has(resolvedHref)) {
      continue;
    }

    const link = document.createElement('link');
    link.rel = 'prefetch';
    link.as = entry.as;
    link.href = entry.href;
    link.dataset.bedroomPrefetch = entry.priority;
    link.dataset.resourceCategory = entry.category;
    document.head.appendChild(link);
    existingHrefs.add(entry.href);
    existingHrefs.add(resolvedHref);
    injected.push(link);
  }

  return injected;
}

interface BedroomCanvasProps {
  isLoading?: boolean;
  isRevealed?: boolean;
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
  onPerfUpdate?: (metrics: PerfMetrics) => void;
  occluded?: boolean;
}

export const BedroomCanvas = memo(forwardRef<BedroomSceneHandle, BedroomCanvasProps>(
  function BedroomCanvas(props, ref) {
    const { isLoading = true, isRevealed = false } = props;
    const containerRef = useRef<HTMLDivElement | null>(null);
    const controllerRef = useRef<BedroomSceneController | null>(null);
    const [webglError, setWebglError] = useState<string | null>(null);

    const callbacksRef = useRef<SceneCallbacks>({
      onProgress: props.onProgress,
      onLoaded: props.onLoaded,
      onPhoneOpenChange: props.onPhoneOpenChange,
      onOpenLetterPrompt: props.onOpenLetterPrompt,
      onExploreModeChange: props.onExploreModeChange,
      onPointerLockChange: props.onPointerLockChange,
      onMonitorViewportChange: props.onMonitorViewportChange,
      onMonitorPowerChange: props.onMonitorPowerChange,
      onOpenDesktopApp: props.onOpenDesktopApp,
      onSectionChange: props.onSectionChange,
      onBookPageChange: props.onBookPageChange,
      onAboutHudReadyChange: props.onAboutHudReadyChange,
      onSelectCertificate: props.onSelectCertificate,
      onPerfUpdate: props.onPerfUpdate,
    });

    callbacksRef.current = {
      onProgress: props.onProgress,
      onLoaded: props.onLoaded,
      onPhoneOpenChange: props.onPhoneOpenChange,
      onOpenLetterPrompt: props.onOpenLetterPrompt,
      onExploreModeChange: props.onExploreModeChange,
      onPointerLockChange: props.onPointerLockChange,
      onMonitorViewportChange: props.onMonitorViewportChange,
      onMonitorPowerChange: props.onMonitorPowerChange,
      onOpenDesktopApp: props.onOpenDesktopApp,
      onSectionChange: props.onSectionChange,
      onBookPageChange: props.onBookPageChange,
      onAboutHudReadyChange: props.onAboutHudReadyChange,
      onSelectCertificate: props.onSelectCertificate,
      onPerfUpdate: props.onPerfUpdate,
    };

    // Defer non-critical diary photos, certificates, and desktop app icons until after
    // the intro reveal completes AND the user first interacts with the page. Using
    // <link rel="prefetch"> avoids startup socket contention with Stage 1 core GLBs,
    // prevents bloating initial payload, and eliminates Chrome unused-preload warnings.
    useLayoutEffect(() => {
      if (isLoading || !isRevealed) {
        return;
      }

      const deferredEntries = selectDeferredPrefetchEntries(
        BEDROOM_RESOURCE_PRIORITY_MAP,
        STARTUP_PRELOAD_URLS,
      );
      if (deferredEntries.length === 0) return;

      let cancelled = false;
      let triggered = false;
      let timerId = 0;
      let idleId = 0;
      const win = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      };

      const runPrefetch = () => {
        if (cancelled) return;
        injectDeferredPrefetchLinks(deferredEntries);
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
        timerId = window.setTimeout(() => {
          if (cancelled) return;
          if (typeof win.requestIdleCallback === 'function') {
            idleId = win.requestIdleCallback(runPrefetch, { timeout: 2500 });
          } else {
            runPrefetch();
          }
        }, 1750);
      };

      window.addEventListener('pointerdown', onFirstInteraction, { passive: true, once: true });
      window.addEventListener('keydown', onFirstInteraction, { passive: true, once: true });
      window.addEventListener('touchstart', onFirstInteraction, { passive: true, once: true });

      return () => {
        cancelled = true;
        removeListeners();
        window.clearTimeout(timerId);
        if (idleId !== 0) win.cancelIdleCallback?.(idleId);
      };
    }, [isLoading, isRevealed]);

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      let controller: BedroomSceneController | null = null;
      try {
        controller = new BedroomSceneController(container, {
          onProgress: (pct, label) => callbacksRef.current.onProgress(pct, label),
          onLoaded: () => callbacksRef.current.onLoaded(),
          onPhoneOpenChange: (isOpen) => callbacksRef.current.onPhoneOpenChange(isOpen),
          onOpenLetterPrompt: () => callbacksRef.current.onOpenLetterPrompt?.(),
          onExploreModeChange: (isActive) => callbacksRef.current.onExploreModeChange(isActive),
          onPointerLockChange: (isLocked) => callbacksRef.current.onPointerLockChange(isLocked),
          onMonitorViewportChange: (rect) => callbacksRef.current.onMonitorViewportChange(rect),
          onMonitorPowerChange: (state, bootStartedAtMs) =>
            callbacksRef.current.onMonitorPowerChange?.(state, bootStartedAtMs),
          onOpenDesktopApp: (appId) => callbacksRef.current.onOpenDesktopApp(appId),
          onSectionChange: (sec) => callbacksRef.current.onSectionChange(sec),
          onBookPageChange: (pageState) => callbacksRef.current.onBookPageChange?.(pageState),
          onAboutHudReadyChange: (ready) => callbacksRef.current.onAboutHudReadyChange?.(ready),
          onSelectCertificate: (cert, allCerts) =>
            callbacksRef.current.onSelectCertificate(cert, allCerts),
          onPerfUpdate: (metrics) => callbacksRef.current.onPerfUpdate?.(metrics),
          onWebGLError: (reason) => setWebglError(reason),
        });
        controllerRef.current = controller;
        if (props.occluded) {
          controller.setOccluded(true);
        }
      } catch (err) {
        console.error('WebGL initialization failed:', err);
        setWebglError('WebGL is unavailable or disabled in this browser.');
        callbacksRef.current.onLoaded();
      }

      return () => {
        controller?.dispose();
        controllerRef.current = null;
      };
    }, []);

    useEffect(() => {
      controllerRef.current?.setOccluded(Boolean(props.occluded));
    }, [props.occluded]);

    // Trigger progressive texture swap (low-resolution mipmaps -> full-resolution textures)
    // as soon as the initial load finishes and the intro reveal is complete.
    useEffect(() => {
      if (!isLoading && isRevealed) {
        controllerRef.current?.notifyRevealComplete();
      }
    }, [isLoading, isRevealed]);

    useImperativeHandle(
      ref,
      () => ({
        focusAboutBook: () => controllerRef.current?.focusAboutBook(),
        focusWorksDesktop: () => controllerRef.current?.focusWorksDesktop(),
        turnBookPage: (direction: 'next' | 'prev') =>
          controllerRef.current?.turnBookPage(direction) ?? false,
        setActiveDesktopApp: (appId: DesktopAppId | null) =>
          controllerRef.current?.setActiveDesktopApp(appId),
        syncDesktopState: (state: DesktopSyncedState) =>
          controllerRef.current?.syncDesktopState(state),
        setPhoneContactsOpen: (isOpen: boolean) =>
          controllerRef.current?.setPhoneContactsOpen(isOpen),
        isPhoneContactsOpen: () => controllerRef.current?.isPhoneContactsOpen() ?? false,
        showPhoneToast: (message: string) =>
          controllerRef.current?.showPhoneToast(message),
        setExploreMode: (enable: boolean, skipReturnFly?: boolean) =>
          controllerRef.current?.setExploreMode(enable, skipReturnFly),
        isExploreMode: () => controllerRef.current?.isExploreMode() ?? false,
        setExploreMoveInput: (right: number, forward: number) =>
          controllerRef.current?.setExploreMoveInput(right, forward),
        toggleExploreFreeLook: () => controllerRef.current?.toggleExploreFreeLook(),
        setOccluded: (occluded: boolean) => controllerRef.current?.setOccluded(occluded),
        notifyRevealComplete: () => controllerRef.current?.notifyRevealComplete(),
        resetCamera: () => controllerRef.current?.resetCamera(),
      }),
      [],
    );

    return (
      <>
        <div
          ref={containerRef}
          id="canvas-container"
          data-texture-tier={!isLoading && isRevealed ? 'high-res' : 'low-res-mip'}
          className="fixed inset-0 h-full w-full"
        />
        {webglError && (
          <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#f6d8e2]/96 p-6 text-[#2e1622]">
            <div className="w-full max-w-md rounded-2xl border-[1.5px] border-[#5c283b] bg-[#faf5ed] p-7 shadow-[6px_6px_0_#6e2a3f]">
              <p className="font-mono text-xs font-bold tracking-[0.2em] text-[#a63a50] uppercase">
                WebGL Fallback
              </p>
              <h2 className="mt-2 font-serif text-2xl font-bold text-[#4a1c2d]">
                3D graphics couldn&apos;t start.
              </h2>
              <p className="mt-2.5 text-sm leading-relaxed text-[#6b4858]">
                {webglError} Try enabling hardware acceleration or reloading, or view Edrian&apos;s
                resume and email directly below.
              </p>
              <div className="mt-6 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="cursor-pointer rounded-lg bg-[#8a2e46] px-4 py-2.5 text-sm font-semibold text-[#faf5ed] transition-colors hover:bg-[#a63a50]"
                >
                  Reload Scene
                </button>
                <a
                  href={CONTACT_INFO.resumeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-lg border border-[#5c283b]/35 bg-white/75 px-4 py-2.5 text-sm font-semibold text-[#4a1c2d] transition-colors hover:bg-white"
                >
                  Resume PDF
                </a>
                <a
                  href={`mailto:${CONTACT_INFO.email}`}
                  className="text-sm font-medium text-[#8a2e46] underline underline-offset-4 hover:text-[#4a1c2d]"
                >
                  Email Edrian
                </a>
              </div>
            </div>
          </div>
        )}
      </>
    );
  },
));
