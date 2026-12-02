import { lazy, Suspense, useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { DESKTOP_APPS, isLandscapeGameApp, type DesktopAppId } from './desktop/types';
import { AppHomeView } from './desktop/AppHomeView';
import { getAppHomeContent, type DesktopAppViewMode } from './desktop/appHomeData';
import { useIsPortraitViewport } from '../hooks/useIsMobileViewport';
import { retryDynamicImport } from '../utils/chunkRecovery';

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

interface MobileProjectPageProps {
  appId: DesktopAppId | null;
  onClose: () => void;
}

const EXIT_DURATION_MS = 230;

export function MobileProjectPage({ appId, onClose }: MobileProjectPageProps) {
  const [displayedAppId, setDisplayedAppId] = useState<DesktopAppId | null>(appId);
  const [isEntered, setIsEntered] = useState(false);
  const [viewMode, setViewMode] = useState<DesktopAppViewMode>('home');
  const [navDirection, setNavDirection] = useState<'initial' | 'forward' | 'back'>('initial');
  const [allowPortraitPlay, setAllowPortraitPlay] = useState(false);
  const [gameMounted, setGameMounted] = useState(false);
  const exitTimerRef = useRef<number | null>(null);
  const isPortrait = useIsPortraitViewport();

  // Manage smooth enter & exit transitions between 3D monitor and separate project page
  useEffect(() => {
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }

    if (appId !== null) {
      setDisplayedAppId(appId);
      setViewMode('home');
      setNavDirection('initial');
      setAllowPortraitPlay(false);
      setGameMounted(false);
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
    }

    setIsEntered(false);
    exitTimerRef.current = window.setTimeout(() => {
      setDisplayedAppId(null);
      setViewMode('home');
      setNavDirection('initial');
      setAllowPortraitPlay(false);
      setGameMounted(false);
      exitTimerRef.current = null;
    }, EXIT_DURATION_MS);

    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, [appId]);

  const app = displayedAppId
    ? (DESKTOP_APPS.find((item) => item.id === displayedAppId) ?? null)
    : null;
  const info = app ? getAppHomeContent(app.id) : null;
  const showingDemo = Boolean(info?.hasDemo && viewMode === 'demo');
  const isGameApp = isLandscapeGameApp(app?.id ?? null);
  const showLandscapeWarning = Boolean(
    showingDemo && isGameApp && isPortrait && !allowPortraitPlay,
  );

  useEffect(() => {
    if (!showingDemo) {
      setGameMounted(false);
      setAllowPortraitPlay(false);
      return;
    }
    if (!showLandscapeWarning) {
      setGameMounted(true);
    }
  }, [showingDemo, showLandscapeWarning]);

  if (!app || !info) return null;

  const stopProp = (e: SyntheticEvent) => {
    e.stopPropagation();
  };

  const handleOpenDemo = () => {
    setNavDirection('forward');
    setViewMode('demo');
  };

  const handleBackToOverview = () => {
    setNavDirection('back');
    setViewMode('home');
  };

  const handleBack = () => {
    if (showingDemo) {
      handleBackToOverview();
    } else {
      onClose();
    }
  };

  const compactLandscapeBar = showingDemo && !isPortrait;
  const contentAnimClass =
    navDirection === 'forward'
      ? 'mobile-page-enter-right'
      : navDirection === 'back'
        ? 'mobile-page-enter-left'
        : '';

  return (
    <div
      data-testid={`mobile-project-page-${app.id}`}
      role="dialog"
      aria-modal="true"
      aria-label={app.name}
      onPointerDown={stopProp}
      onPointerUp={stopProp}
      onClick={stopProp}
      onWheel={stopProp}
      className={`fixed inset-0 z-50 flex flex-col bg-[#fff7f2] text-[#462842] transition-[transform,opacity] will-change-[transform,opacity] motion-reduce:transition-none ${
        isEntered
          ? 'pointer-events-auto translate-y-0 scale-100 opacity-100 duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]'
          : 'pointer-events-none translate-y-7 scale-[0.985] opacity-0 duration-220 ease-[cubic-bezier(0.4,0,1,1)]'
      }`}
      style={{
        fontFamily: '"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        contain: 'layout paint style',
      }}
    >
      {/* Mobile Top App Bar */}
      <header
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
        className={`shrink-0 border-b transition-colors duration-250 ${
          showingDemo
            ? 'border-white/10 bg-[#11141a] text-zinc-100'
            : 'border-[#5a3454]/14 bg-[#fff7f2] text-[#462842]'
        }`}
      >
        <div
          className={`flex items-center justify-between gap-2 px-3 transition-[height] duration-200 ${
            compactLandscapeBar ? 'h-11' : 'h-14'
          }`}
        >
          <button
            type="button"
            onClick={handleBack}
            aria-label={showingDemo ? `Back to ${app.name} overview` : 'Back to Projects'}
            className={`inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center gap-1.5 rounded-full px-3 text-[13.5px] font-semibold transition-colors ${
              showingDemo
                ? 'text-zinc-100 active:bg-white/10'
                : 'text-[#5a3454] active:bg-[#5a3454]/10'
            }`}
          >
            <svg
              viewBox="0 0 16 16"
              className="h-4 w-4 shrink-0"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M10.5 3.5L6 8l4.5 4.5" />
            </svg>
            <span>{showingDemo ? 'Overview' : 'Projects'}</span>
          </button>

          <div className="flex min-w-0 flex-1 items-center justify-center gap-2">
            <img
              src={app.iconSrc}
              alt=""
              draggable={false}
              className={`h-6 w-6 shrink-0 rounded-md object-contain ${
                app.id === 'pockettrades' && !showingDemo ? 'mix-blend-multiply' : ''
              }`}
            />
            <span
              className={`truncate text-[14.5px] font-bold tracking-tight transition-colors duration-250 ${
                showingDemo ? 'text-zinc-100' : 'text-[#5a3454]'
              }`}
              style={{ fontFamily: '"Manrope", "DM Sans", sans-serif' }}
            >
              {app.name}
            </span>
          </div>

          {showingDemo ? (
            <button
              type="button"
              onClick={onClose}
              aria-label={`Close ${app.name}`}
              className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-full text-zinc-300 transition-colors active:bg-white/10"
            >
              <svg
                viewBox="0 0 16 16"
                className="h-4.5 w-4.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M4 4l8 8M12 4l-8 8" />
              </svg>
            </button>
          ) : (
            <a
              href={info.repoUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`View ${app.name} on GitHub`}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#5a3454] transition-colors active:bg-[#5a3454]/10"
            >
              <svg viewBox="0 0 16 16" fill="currentColor" className="h-[18px] w-[18px]" aria-hidden="true">
                <path d="M8 0C3.58 0 0 3.58 0 8a8 8 0 0 0 5.47 7.59c.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.65 7.65 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
              </svg>
            </a>
          )}
        </div>
      </header>

      {/* Main Page Content with Directional Slide Transitions */}
      {!showingDemo ? (
        <div
          key={`${app.id}-home`}
          className={`min-h-0 flex-1 overflow-hidden ${contentAnimClass}`}
        >
          <AppHomeView
            app={app}
            mobileLayout
            onOpenDemo={handleOpenDemo}
          />
        </div>
      ) : (
        <div
          key={`${app.id}-demo`}
          className={`relative min-h-0 flex-1 overflow-auto bg-[#14171f] ${contentAnimClass}`}
        >
          {(!isGameApp || gameMounted) && (
            <Suspense
              fallback={
                <div className="flex h-full w-full items-center justify-center bg-[#14171f] text-sm font-medium text-zinc-400">
                  Loading {app.name}...
                </div>
              }
            >
              {app.id === 'pockettrades' && <PocketTradeApp />}
              {app.id === 'studentflow' && <StudentFlowApp />}
              {app.id === 'chemquest' && <ChemQuestApp />}
              {app.id === 'typeduel' && <TypeDuelApp />}
            </Suspense>
          )}

          {/* Rotate-to-Landscape Warning for Mobile Games in Portrait */}
          {showLandscapeWarning && (
            <div
              data-testid="landscape-warning-overlay"
              role="alert"
              className="mobile-page-fade-scale absolute inset-0 z-40 flex flex-col items-center justify-center bg-[#14171f]/96 px-7 text-center text-[#fff7f2]"
            >
              {/* Rotate Phone Illustration */}
              <div className="mb-6 flex h-24 w-24 items-center justify-center rounded-3xl border border-[#f47b84]/35 bg-[#5a3454]/30">
                <svg
                  viewBox="0 0 64 64"
                  className="h-14 w-14 text-[#fff7f2]"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  {/* Vertical phone outline (faded start) */}
                  <rect
                    x="14"
                    y="12"
                    width="18"
                    height="32"
                    rx="3.5"
                    className="stroke-white/35"
                    strokeDasharray="3 3"
                  />
                  {/* Horizontal landscape phone (target) */}
                  <rect
                    x="22"
                    y="32"
                    width="32"
                    height="20"
                    rx="3.5"
                    className="fill-[#5a3454]/60 stroke-[#fff7f2]"
                  />
                  <line x1="48" y1="39" x2="48" y2="45" className="stroke-[#f47b84]" />
                  {/* Curved rotation arrow */}
                  <path
                    d="M39 14c7.5 1.5 13 7 14 14"
                    className="stroke-[#f47b84]"
                    strokeWidth="2.6"
                  />
                  <path
                    d="M49 25l4 3.5 3.5-4"
                    className="stroke-[#f47b84]"
                    strokeWidth="2.6"
                  />
                </svg>
              </div>

              <p className="text-[11.5px] font-bold tracking-[0.14em] text-[#f47b84] uppercase">
                Landscape Recommended
              </p>
              <h2
                className="mt-2 max-w-[18ch] text-[22px] leading-[1.2] font-extrabold tracking-tight text-[#fff7f2]"
                style={{ fontFamily: '"Manrope", "DM Sans", sans-serif' }}
              >
                Rotate your phone to landscape
              </h2>
              <p className="mt-3 max-w-[30ch] text-[14px] leading-[1.6] text-zinc-300">
                {app.name} is built for a wide screen. Turn your device sideways to play with full
                controls and clear visibility.
              </p>

              <div className="mt-7 flex w-full max-w-[260px] flex-col gap-2.5">
                <button
                  type="button"
                  onClick={handleBackToOverview}
                  className="flex min-h-[46px] w-full cursor-pointer items-center justify-center rounded-full bg-[#fff7f2] px-5 text-[14px] font-bold text-[#462842] transition-colors active:bg-[#f5e3dc]"
                  style={{ fontFamily: '"Manrope", "DM Sans", sans-serif' }}
                >
                  Back to Overview
                </button>
                <button
                  type="button"
                  onClick={() => setAllowPortraitPlay(true)}
                  className="flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-full border border-white/15 px-5 text-[13px] font-semibold text-zinc-300 transition-colors active:bg-white/10"
                >
                  Continue in portrait anyway
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
