import { lazy, memo, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type {
  DesktopIconPos,
  DesktopSyncedState,
  MonitorPowerState,
  MonitorViewportRect,
} from '../types/scene';
import {
  clampIconPosition,
  clampWindowPosition,
  DEFAULT_ICON_POSITIONS,
  DEFAULT_WIN_POS,
  DEFAULT_WIN_SIZE,
  DESKTOP_FONT_STACK,
  DESKTOP_WALLPAPER_URL,
  DESKTOP_WORKAREA_H,
  formatDesktopClock,
  MONITOR_BOOT_DURATION_MS,
  MONITOR_TASKBAR_H,
  MONITOR_VIRTUAL_H,
  MONITOR_VIRTUAL_W,
} from '../scene/desktopLayout';
import { retryDynamicImport } from '../utils/chunkRecovery';
import { DESKTOP_APPS, type DesktopAppId, type DesktopAppMeta } from './desktop/types';
import { AppHomeView } from './desktop/AppHomeView';
import { DesktopGithubWidget } from './desktop/DesktopGithubWidget';
import { DesktopMusicWidget } from './desktop/DesktopMusicWidget';
import {
  createInitialAppViews,
  getAppHomeContent,
  type DesktopAppViewMode,
} from './desktop/appHomeData';

const PocketTradeApp = lazy(() =>
  retryDynamicImport(() => import('./desktop/PocketTradeApp')).then((m) => ({
    default: m.PocketTradeApp,
  })),
);
const StudentFlowApp = lazy(() =>
  retryDynamicImport(() => import('./desktop/StudentFlowApp')).then((m) => ({
    default: m.StudentFlowApp,
  })),
);
const ChemQuestApp = lazy(() =>
  retryDynamicImport(() => import('./desktop/ChemQuestApp')).then((m) => ({
    default: m.ChemQuestApp,
  })),
);
const TypeDuelApp = lazy(() =>
  retryDynamicImport(() => import('./desktop/TypeDuelApp')).then((m) => ({
    default: m.TypeDuelApp,
  })),
);

const prewarmedOverlayImages: HTMLImageElement[] = [];
let overlayPrewarmPromise: Promise<void> | null = null;

/**
 * Sequentially decodes desktop wallpaper and all app icon bitmaps in idle background
 * so revealing the HTML DesktopMonitorOverlay never bursts all decoders in one frame.
 */
export function prewarmDesktopOverlayAssets(): Promise<void> {
  if (overlayPrewarmPromise) return overlayPrewarmPromise;
  if (typeof Image === 'undefined') {
    overlayPrewarmPromise = Promise.resolve();
    return overlayPrewarmPromise;
  }
  const urls = [DESKTOP_WALLPAPER_URL, ...DESKTOP_APPS.map((app) => app.iconSrc)];
  overlayPrewarmPromise = (async () => {
    for (let i = 0; i < urls.length; i++) {
      const img = new Image();
      img.decoding = 'async';
      img.src = urls[i];
      prewarmedOverlayImages.push(img);
      if (typeof img.decode === 'function') {
        await img.decode().catch(() => undefined);
      }
      await new Promise<void>((resolve) => {
        window.setTimeout(resolve, 16);
      });
    }
  })();
  return overlayPrewarmPromise;
}

interface DesktopMonitorOverlayProps {
  rect: MonitorViewportRect | null;
  activeAppId: DesktopAppId | null;
  visible: boolean;
  isMobile?: boolean;
  pcPowerState?: MonitorPowerState;
  pcBootStartedAt?: number | null;
  onSelectApp: (appId: DesktopAppId | null) => void;
  onSyncDesktopState?: (state: DesktopSyncedState) => void;
  onExitMonitor: () => void;
}

const AppIconGraphic = memo(function AppIconGraphic({
  app,
  size = 'lg',
}: {
  app: DesktopAppMeta;
  size?: 'xs' | 'sm' | 'lg';
}) {
  const dim =
    size === 'xs'
      ? 'h-[20px] w-[20px] rounded-[5px]'
      : size === 'sm'
        ? 'h-4 w-4 rounded'
        : 'h-[50px] w-[50px] rounded-[12px]';
  return (
    <div
      className={`pointer-events-none shrink-0 overflow-hidden border border-white/20 ${
        size === 'lg' ? 'shadow-md' : ''
      } ${dim}`}
      style={{ backgroundColor: app.iconBg }}
    >
      <img
        src={app.iconSrc}
        alt={app.name}
        draggable={false}
        className="h-full w-full object-cover"
      />
    </div>
  );
});

/**
 * Minimalistic twilight plum-lavender atmospheric wallpaper matching the bedroom palette,
 * with a deep plum-indigo fallback gradient and subtle left-edge scrim for icon legibility.
 */
const DesktopWallpaper = memo(function DesktopWallpaper() {
  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-0 overflow-hidden bg-gradient-to-br from-[#1d172e] via-[#41355e] to-[#7d5472]"
      style={{ height: `${DESKTOP_WORKAREA_H}px` }}
    >
      <img
        src={DESKTOP_WALLPAPER_URL}
        alt=""
        aria-hidden="true"
        draggable={false}
        referrerPolicy="no-referrer"
        className="block h-full w-full object-cover object-center select-none"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-r from-[#120d1c]/28 via-transparent to-transparent"
      />
    </div>
  );
});

export const DesktopMonitorOverlay = memo(function DesktopMonitorOverlay({
  rect,
  activeAppId,
  visible,
  isMobile = false,
  pcPowerState = 'on',
  pcBootStartedAt = null,
  onSelectApp,
  onSyncDesktopState,
}: DesktopMonitorOverlayProps) {
  const [openApps, setOpenApps] = useState<DesktopAppId[]>([]);
  const [appViews, setAppViews] = useState<Record<DesktopAppId, DesktopAppViewMode>>(
    createInitialAppViews,
  );
  const [maximized, setMaximized] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [isEntered, setIsEntered] = useState(false);
  const [clockText, setClockText] = useState('');
  const [taskbarMenu, setTaskbarMenu] = useState<{
    appId: DesktopAppId;
    left: number;
  } | null>(null);

  // Draggable desktop shortcut icon positions
  const [iconPositions, setIconPositions] =
    useState<Record<DesktopAppId, DesktopIconPos>>(DEFAULT_ICON_POSITIONS);
  const [draggingIconId, setDraggingIconId] = useState<DesktopAppId | null>(null);
  const iconDragRef = useRef<{
    id: DesktopAppId;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  // Draggable application window position
  const [winPos, setWinPos] = useState(DEFAULT_WIN_POS);
  const [draggingWindow, setDraggingWindow] = useState(false);
  const winDragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  // Track opened apps in the taskbar (only show apps that have been opened and not closed)
  useEffect(() => {
    if (activeAppId && !isMobile) {
      setOpenApps((prev) => (prev.includes(activeAppId) ? prev : [...prev, activeAppId]));
    }
  }, [activeAppId, isMobile]);

  // Sync desktop state back to 3D monitorOS texture once settled (avoid 2K canvas redraw per drag pixel)
  useEffect(() => {
    if (draggingIconId !== null || draggingWindow) return;
    onSyncDesktopState?.({
      activeAppId: isMobile ? null : activeAppId,
      openApps: isMobile ? [] : openApps,
      minimized: isMobile ? false : minimized,
      maximized: isMobile ? false : maximized,
      winPos,
      iconPositions,
    });
  }, [
    isMobile,
    activeAppId,
    openApps,
    minimized,
    maximized,
    winPos,
    iconPositions,
    draggingIconId,
    draggingWindow,
    onSyncDesktopState,
  ]);

  // Update taskbar clock
  useEffect(() => {
    const updateClock = () => setClockText(formatDesktopClock(new Date()));
    updateClock();
    const id = window.setInterval(updateClock, 10000);
    return () => window.clearInterval(id);
  }, []);

  // Trigger enter animation when opening or switching an app
  useEffect(() => {
    if (activeAppId) {
      setMinimized(false);
      setIsEntered(false);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          setIsEntered(true);
        });
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    } else {
      setIsEntered(false);
    }
  }, [activeAppId]);

  const activeApp = activeAppId
    ? (DESKTOP_APPS.find((app) => app.id === activeAppId) ?? null)
    : null;

  const lastRectRef = useRef<MonitorViewportRect | null>(null);
  if (rect !== null) {
    lastRectRef.current = rect;
  }
  const boxRect = rect ?? lastRectRef.current;

  const scaleX = boxRect && boxRect.width >= 80 ? boxRect.width / MONITOR_VIRTUAL_W : 1;
  const scaleY = boxRect && boxRect.height >= 60 ? boxRect.height / MONITOR_VIRTUAL_H : 1;

  // Dismiss taskbar context menu when overlay hides or user presses Escape
  useEffect(() => {
    if (!visible) setTaskbarMenu(null);
  }, [visible]);

  useEffect(() => {
    if (!taskbarMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setTaskbarMenu(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [taskbarMenu]);

  const closeAppById = (closingId: DesktopAppId) => {
    setTaskbarMenu(null);
    const remaining = openApps.filter((id) => id !== closingId);
    setOpenApps(remaining);
    setAppViews((prev) => ({ ...prev, [closingId]: 'home' }));
    if (activeAppId === closingId) {
      setMaximized(false);
      setMinimized(false);
      onSelectApp(remaining.length > 0 ? remaining[remaining.length - 1] : null);
    }
  };

  const openAppFromTaskbar = (appId: DesktopAppId) => {
    setTaskbarMenu(null);
    if (activeAppId === appId) {
      if (minimized) {
        setMinimized(false);
        setIsEntered(false);
        requestAnimationFrame(() => setIsEntered(true));
      }
    } else {
      onSelectApp(appId);
    }
  };

  const handleCloseWindow = () => {
    if (!activeAppId) return;
    closeAppById(activeAppId);
  };

  const setAppViewMode = (appId: DesktopAppId, mode: DesktopAppViewMode) => {
    if (mode === 'demo' && !getAppHomeContent(appId).hasDemo) return;
    setAppViews((prev) => ({ ...prev, [appId]: mode }));
  };

  const handleTaskbarAppClick = (appId: DesktopAppId) => {
    setTaskbarMenu(null);
    if (activeAppId === appId) {
      if (minimized) {
        setMinimized(false);
        setIsEntered(false);
        requestAnimationFrame(() => setIsEntered(true));
      } else {
        setMinimized(true);
      }
    } else {
      onSelectApp(appId);
    }
  };

  const isBootingOrOff = pcPowerState !== 'on';
  const bootElapsedMs = useMemo(
    () =>
      pcPowerState === 'booting' && pcBootStartedAt !== null
        ? Math.min(MONITOR_BOOT_DURATION_MS, Math.max(0, performance.now() - pcBootStartedAt))
        : 0,
    [pcPowerState, pcBootStartedAt],
  );
  const bootOrbitPeriodMs = Math.round(MONITOR_BOOT_DURATION_MS / 2.25);
  const bootDotStepMs = MONITOR_BOOT_DURATION_MS * (0.085 / 2.25);
  const bootWelcomeDelayMs = Math.round(MONITOR_BOOT_DURATION_MS * 0.72 - bootElapsedMs);
  const bootWelcomeDurationMs = Math.round(MONITOR_BOOT_DURATION_MS * 0.14);

  const isOverlayInteractive =
    visible && rect !== null && rect.width >= 120 && rect.height >= 80;

  return (
    <div
      style={{
        left: boxRect ? `${boxRect.left}px` : '0px',
        top: boxRect ? `${boxRect.top}px` : '0px',
        width: boxRect ? `${boxRect.width}px` : '1px',
        height: boxRect ? `${boxRect.height}px` : '1px',
        opacity: isOverlayInteractive ? 1 : 0,
        visibility: isOverlayInteractive ? 'visible' : 'hidden',
        pointerEvents: isOverlayInteractive ? 'auto' : 'none',
      }}
      className="fixed z-20 overflow-clip bg-transparent font-sans text-zinc-100 select-none"
      onScroll={(e) => {
        e.currentTarget.scrollTop = 0;
        e.currentTarget.scrollLeft = 0;
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (taskbarMenu && !(e.target as HTMLElement).closest('[data-testid="taskbar-context-menu"]')) {
          setTaskbarMenu(null);
        }
      }}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Fixed 1024x620 virtual monitor coordinate space scaled proportionally to the 3D screen */}
      <div
        style={{
          left: '0px',
          top: '0px',
          width: `${MONITOR_VIRTUAL_W}px`,
          height: `${MONITOR_VIRTUAL_H}px`,
          transform: `scale(${scaleX}, ${scaleY})`,
          transformOrigin: 'top left',
          fontFamily: DESKTOP_FONT_STACK,
        }}
        onScroll={(e) => {
          e.currentTarget.scrollTop = 0;
          e.currentTarget.scrollLeft = 0;
        }}
        className="absolute overflow-clip"
      >
        {/* 1. Minimalistic Pastel Plum & Rose Desktop Wallpaper */}
        <DesktopWallpaper />

        {/* 2. Draggable Desktop Shortcut Icons (with reliable setPointerCapture drag-hold) */}
        <div
          data-testid="desktop-backdrop"
          className="absolute inset-x-0 top-0 overflow-clip"
          style={{ height: `${DESKTOP_WORKAREA_H}px` }}
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) {
              e.preventDefault();
            }
          }}
          onClick={(e) => {
            if (
              e.target === e.currentTarget &&
              activeAppId !== null &&
              !minimized &&
              !draggingWindow &&
              draggingIconId === null
            ) {
              setMinimized(true);
            }
          }}
        >
          {DESKTOP_APPS.map((app) => {
            const pos = iconPositions[app.id];
            const isDragging = draggingIconId === app.id;
            return (
              <button
                key={app.id}
                type="button"
                style={{
                  left: `${pos.x}px`,
                  top: `${pos.y}px`,
                  width: '104px',
                  height: '96px',
                  touchAction: 'none',
                }}
                onDragStart={(e) => e.preventDefault()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (activeAppId === app.id && minimized) {
                      setMinimized(false);
                      setIsEntered(false);
                      requestAnimationFrame(() => setIsEntered(true));
                    } else {
                      onSelectApp(app.id);
                    }
                  }
                }}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.preventDefault();
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  iconDragRef.current = {
                    id: app.id,
                    pointerId: e.pointerId,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    origX: pos.x,
                    origY: pos.y,
                    moved: false,
                  };
                  if (!isMobile) {
                    setDraggingIconId(app.id);
                  }
                }}
                onPointerMove={(e) => {
                  const d = iconDragRef.current;
                  if (!d || d.id !== app.id || d.pointerId !== e.pointerId) return;
                  if (isMobile) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const dx = (e.clientX - d.startClientX) / Math.max(0.1, scaleX);
                  const dy = (e.clientY - d.startClientY) / Math.max(0.1, scaleY);
                  if (Math.hypot(dx, dy) > 4) {
                    d.moved = true;
                  }
                  const nextPos = clampIconPosition(d.origX + dx, d.origY + dy);
                  setIconPositions((prev) => ({
                    ...prev,
                    [app.id]: nextPos,
                  }));
                }}
                onPointerUp={(e) => {
                  const d = iconDragRef.current;
                  if (!d || d.id !== app.id || d.pointerId !== e.pointerId) return;
                  e.preventDefault();
                  e.stopPropagation();
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                  const wasMoved = isMobile
                    ? Math.hypot(e.clientX - d.startClientX, e.clientY - d.startClientY) > 18
                    : d.moved;
                  iconDragRef.current = null;
                  setDraggingIconId(null);

                  if (!wasMoved) {
                    if (!isMobile && activeAppId === app.id && minimized) {
                      setMinimized(false);
                      setIsEntered(false);
                      requestAnimationFrame(() => setIsEntered(true));
                    } else {
                      onSelectApp(app.id);
                    }
                  }
                }}
                onPointerCancel={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                  iconDragRef.current = null;
                  setDraggingIconId(null);
                }}
                className={`group absolute flex flex-col items-center justify-start rounded-[10px] border-0 bg-transparent p-0 pt-[9px] select-none focus:outline-none ${
                  isDragging
                    ? 'z-30 cursor-grabbing bg-white/15 ring-1 ring-sky-400/60'
                    : isMobile
                      ? 'cursor-pointer active:bg-white/15'
                      : 'cursor-grab hover:bg-white/10 hover:ring-1 hover:ring-white/15'
                }`}
              >
                <AppIconGraphic app={app} size="lg" />
                <span className="mt-2 text-center text-[12px] leading-none font-semibold text-zinc-100 drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]">
                  {app.shortLabel}
                </span>
              </button>
            );
          })}

          {/* Top-right 3D Speaker Music Player Widget & Bottom-right GitHub Contributions Widget */}
          {!isMobile && (
            <>
              <DesktopMusicWidget />
              <DesktopGithubWidget />
            </>
          )}
        </div>

        {/* 3. Draggable & Animated Application Window (with pointer capture on titlebar + drag shield over iframe/canvas) */}
        {!isMobile && activeApp && (
          <div
            style={
              maximized
                ? {
                    left: '0px',
                    top: '0px',
                    width: `${MONITOR_VIRTUAL_W}px`,
                    height: `${MONITOR_VIRTUAL_H - MONITOR_TASKBAR_H}px`,
                  }
                : {
                    left: `${winPos.x}px`,
                    top: `${winPos.y}px`,
                    width: `${DEFAULT_WIN_SIZE.w}px`,
                    height: `${DEFAULT_WIN_SIZE.h}px`,
                  }
            }
            onScroll={(e) => {
              e.currentTarget.scrollTop = 0;
              e.currentTarget.scrollLeft = 0;
            }}
            className={`absolute z-20 flex flex-col overflow-clip border border-white/15 bg-[#14171f] shadow-[0_24px_60px_rgba(0,0,0,0.75)] ${
              maximized ? 'rounded-none border-0' : 'rounded-lg'
            } ${
              draggingWindow
                ? ''
                : 'transition-[transform,opacity] duration-150 ease-out'
            } ${
              !isEntered || minimized
                ? 'pointer-events-none scale-[0.97] opacity-0'
                : 'scale-100 opacity-100'
            }`}
          >
            {/* Draggable Window Titlebar with Pointer Capture */}
            <div
              style={{ touchAction: 'none' }}
              onDragStart={(e) => e.preventDefault()}
              onPointerDown={(e) => {
                if (e.button !== 0 || maximized) return;
                if ((e.target as HTMLElement).closest('button')) return;
                e.preventDefault();
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                winDragRef.current = {
                  pointerId: e.pointerId,
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                  origX: winPos.x,
                  origY: winPos.y,
                };
                setDraggingWindow(true);
              }}
              onPointerMove={(e) => {
                const d = winDragRef.current;
                if (!d || d.pointerId !== e.pointerId) return;
                e.preventDefault();
                e.stopPropagation();
                const dx = (e.clientX - d.startClientX) / Math.max(0.1, scaleX);
                const dy = (e.clientY - d.startClientY) / Math.max(0.1, scaleY);
                setWinPos(clampWindowPosition(d.origX + dx, d.origY + dy));
              }}
              onPointerUp={(e) => {
                const d = winDragRef.current;
                if (!d || d.pointerId !== e.pointerId) return;
                e.preventDefault();
                e.stopPropagation();
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
                winDragRef.current = null;
                setDraggingWindow(false);
              }}
              onPointerCancel={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
                winDragRef.current = null;
                setDraggingWindow(false);
              }}
              onDoubleClick={() => setMaximized((prev) => !prev)}
              className={`flex h-8 shrink-0 items-center justify-between border-b border-white/10 bg-[#1b1f2a] px-3 select-none ${
                maximized ? 'cursor-default' : draggingWindow ? 'cursor-grabbing' : 'cursor-grab'
              }`}
            >
              <div className="pointer-events-none flex items-center gap-2">
                <AppIconGraphic app={activeApp} size="sm" />
                <span className="text-[11px] font-semibold text-zinc-200">
                  {activeApp.name}
                </span>
                <span className="text-[10px] text-zinc-400">· {activeApp.category}</span>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setMinimized(true)}
                  title="Minimize"
                  aria-label="Minimize window"
                  className="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-zinc-400 transition hover:bg-white/10 hover:text-white"
                >
                  <svg
                    viewBox="0 0 16 16"
                    className="h-3 w-3"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  >
                    <path d="M3.5 8.5h9" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={() => setMaximized((prev) => !prev)}
                  title={maximized ? 'Restore' : 'Maximize'}
                  aria-label={maximized ? 'Restore window' : 'Maximize window'}
                  className="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-zinc-400 transition hover:bg-white/10 hover:text-white"
                >
                  {maximized ? (
                    <svg
                      viewBox="0 0 16 16"
                      className="h-3 w-3"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    >
                      <rect x="3" y="5" width="8" height="8" rx="1" />
                      <path d="M5 5V3.5A.5.5 0 0 1 5.5 3H12.5a.5.5 0 0 1 .5.5V10.5a.5.5 0 0 1-.5.5H11" />
                    </svg>
                  ) : (
                    <svg
                      viewBox="0 0 16 16"
                      className="h-3 w-3"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    >
                      <rect x="3" y="3" width="10" height="10" rx="1" />
                    </svg>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleCloseWindow}
                  title="Close"
                  aria-label="Close application"
                  className="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-zinc-400 transition hover:bg-rose-500/80 hover:text-white"
                >
                  <svg
                    viewBox="0 0 16 16"
                    className="h-3.5 w-3.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  >
                    <path d="M4 4l8 8M12 4l-8 8" />
                  </svg>
                </button>
              </div>
            </div>

            <div
              data-app-view={appViews[activeApp.id]}
              className="relative flex min-h-0 flex-1 flex-col overflow-hidden select-text"
            >
              {/* Drag shield prevents inner canvases/elements from swallowing pointer events while dragging */}
              {draggingWindow && <div className="absolute inset-0 z-50 cursor-grabbing" />}

              {!getAppHomeContent(activeApp.id).hasDemo || appViews[activeApp.id] === 'home' ? (
                <AppHomeView
                  app={activeApp}
                  onOpenDemo={() => setAppViewMode(activeApp.id, 'demo')}
                />
              ) : (
                <>
                  {/* Consistent Back / Home bar inside the Demo app */}
                  <div className="flex h-8 shrink-0 items-center justify-between border-b border-white/10 bg-[#0d1118] px-3">
                    <button
                      type="button"
                      onClick={() => setAppViewMode(activeApp.id, 'home')}
                      aria-label={`Back to ${activeApp.name} Home`}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-white/15 bg-white/8 px-2.5 py-0.5 text-[11px] font-medium text-zinc-100 transition hover:bg-white/15"
                    >
                      <svg
                        viewBox="0 0 16 16"
                        className="h-3 w-3"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.7"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M10 3.5L5.5 8 10 12.5" />
                      </svg>
                      <span>Home</span>
                    </button>
                    <span className="text-[11px] font-medium text-zinc-400">
                      {`${activeApp.name} · Interactive Demo`}
                    </span>
                  </div>

                  <div className="relative min-h-0 flex-1 overflow-hidden">
                    <Suspense
                      fallback={
                        <div className="flex h-full w-full items-center justify-center bg-[#14171f] text-xs font-medium text-zinc-400">
                          Loading {activeApp.name}...
                        </div>
                      }
                    >
                      {activeApp.id === 'pockettrades' && <PocketTradeApp />}
                      {activeApp.id === 'studentflow' && <StudentFlowApp />}
                      {activeApp.id === 'chemquest' && <ChemQuestApp />}
                      {activeApp.id === 'typeduel' && <TypeDuelApp />}
                    </Suspense>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Taskbar Right-Click Context Menu */}
        {!isMobile && taskbarMenu && (
          <div
            data-testid="taskbar-context-menu"
            role="menu"
            aria-label="Application taskbar options"
            style={{
              left: `${taskbarMenu.left}px`,
              bottom: `${MONITOR_TASKBAR_H + 6}px`,
            }}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="absolute z-40 w-[144px] rounded-lg border border-white/15 bg-[#181c26]/97 p-1 shadow-[0_14px_34px_rgba(0,0,0,0.62)]"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => openAppFromTaskbar(taskbarMenu.appId)}
              className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12px] font-medium text-zinc-100 transition-colors hover:bg-white/12"
            >
              <svg
                viewBox="0 0 16 16"
                className="h-3.5 w-3.5 shrink-0 text-zinc-300"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="2.5" y="3" width="11" height="10" rx="1.5" />
                <path d="M2.5 6h11" />
              </svg>
              <span>Open</span>
            </button>
            <div className="my-1 h-px bg-white/10" />
            <button
              type="button"
              role="menuitem"
              onClick={() => closeAppById(taskbarMenu.appId)}
              className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12px] font-medium text-zinc-200 transition-colors hover:bg-rose-500/22 hover:text-rose-200"
            >
              <svg
                viewBox="0 0 16 16"
                className="h-3.5 w-3.5 shrink-0"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
              </svg>
              <span>Close</span>
            </button>
          </div>
        )}

        {/* 4. Bottom Linux Panel Taskbar — ONLY shows currently opened applications */}
        <div
          style={{ height: `${MONITOR_TASKBAR_H}px` }}
          onContextMenu={(e) => e.preventDefault()}
          className="absolute inset-x-0 bottom-0 z-30 flex items-center justify-between border-t border-white/10 bg-[#11141a] px-[14px]"
        >
          <div className="flex items-center">
            {/* Opened Applications ONLY */}
            <div className="flex items-center gap-[6px]">
              {!isMobile && openApps.map((appId, idx) => {
                const app = DESKTOP_APPS.find((a) => a.id === appId);
                if (!app) return null;
                const isAct = activeAppId === app.id;
                const isFocused = isAct && !minimized;
                return (
                  <button
                    key={app.id}
                    type="button"
                    data-testid={`taskbar-app-${app.id}`}
                    onClick={() => handleTaskbarAppClick(app.id)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const left = Math.min(MONITOR_VIRTUAL_W - 156, 14 + idx * (132 + 6));
                      setTaskbarMenu({ appId: app.id, left });
                    }}
                    title={app.name}
                    className={`relative flex h-8 w-[132px] cursor-pointer items-center gap-[8px] rounded-[6px] px-[10px] transition-colors duration-150 ${
                      isFocused
                        ? 'text-white hover:bg-white/[0.06]'
                        : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white'
                    }`}
                  >
                    <AppIconGraphic app={app} size="xs" />
                    <span className="truncate text-[11px] font-semibold tracking-tight">
                      {app.shortLabel}
                    </span>
                    <span
                      className={`absolute bottom-[2px] left-1/2 h-[2px] -translate-x-1/2 rounded-full transition-[width,background-color] ${
                        isFocused ? 'w-6 bg-sky-400' : 'w-[10px] bg-zinc-400'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Linux System Tray & Clock */}
          <div className="flex items-center text-[11px] font-medium text-zinc-300">
            <span>{clockText}</span>
          </div>
        </div>

        {/* 5. Standard OS Boot Curtain (GPU-composited CSS timeline, blocks interaction until boot finishes) */}
        {isBootingOrOff && (
          <div
            aria-label="System booting"
            style={
              pcPowerState === 'booting'
                ? {
                    animation: `monitorBootCurtainFade ${MONITOR_BOOT_DURATION_MS}ms linear -${Math.round(bootElapsedMs)}ms 1 forwards`,
                  }
                : { opacity: 1 }
            }
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-[#05070b] select-none"
          >
            {pcPowerState === 'booting' && (
              <div className="relative -mt-4 flex flex-col items-center">
                {/* Clean 4-quadrant diamond emblem with centered cross cutout */}
                <svg
                  width="44"
                  height="44"
                  viewBox="0 0 44 44"
                  aria-hidden="true"
                  className="block shrink-0"
                >
                  <polygon points="20.15,20.15 2.85,20.15 20.15,2.85" fill="#38bdf8" />
                  <polygon points="23.85,20.15 23.85,2.85 41.15,20.15" fill="#38bdf8" />
                  <polygon points="20.15,23.85 20.15,41.15 2.85,23.85" fill="#38bdf8" />
                  <polygon points="23.85,23.85 41.15,23.85 23.85,41.15" fill="#38bdf8" />
                </svg>

                {/* Windows/Linux-style orbiting dots loader */}
                <div className="relative mt-[26px] h-[34px] w-[34px]">
                  {[0, 1, 2, 3, 4].map((idx) => (
                    <span
                      key={idx}
                      style={{ opacity: 0.95 - idx * 0.12 }}
                      className="pointer-events-none absolute inset-0"
                    >
                      <span
                        style={{
                          opacity: 0,
                          animation: `monitorBootDotOrbit ${bootOrbitPeriodMs}ms cubic-bezier(0.55, 0.08, 0.45, 0.92) ${Math.round(idx * bootDotStepMs - bootElapsedMs)}ms infinite`,
                        }}
                        className="monitor-boot-dot absolute top-1/2 left-1/2 -mt-[2.4px] -ml-[2.4px] h-[4.8px] w-[4.8px] rounded-full bg-zinc-100"
                      />
                    </span>
                  ))}
                </div>

                <div
                  style={{
                    animation: `monitorBootWelcomeIn ${bootWelcomeDurationMs}ms ease-out ${bootWelcomeDelayMs}ms both`,
                  }}
                  className="mt-4 h-4 text-[12px] font-medium text-zinc-400"
                >
                  Welcome
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
});
