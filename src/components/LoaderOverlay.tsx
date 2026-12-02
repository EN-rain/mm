import { useEffect, useRef, useState } from 'react';
import type { IntroRevealRenderer } from '../scene/IntroRevealRenderer';
import { computePictureFrameDomState } from '../scene/revealPresets';
import { LoaderDoodles } from './LoaderDoodles';

interface LoaderOverlayProps {
  progress: number;
  status: string;
  hidden: boolean;
  onRevealComplete?: () => void;
}

const LOADING_BACKDROP_GRADIENT =
  'radial-gradient(ellipse 96% 110% at 18% 15%, rgba(255, 239, 241, 0.58) 0%, rgba(246, 216, 226, 0.96) 54%, #edd0dc 100%), #f6d8e2';

export function LoaderOverlay({ progress, hidden, onRevealComplete }: LoaderOverlayProps) {
  const clamped = Math.max(0, Math.min(100, Math.floor(progress)));
  const loadingRef = useRef<HTMLDivElement | null>(null);
  const loadingUiRef = useRef<HTMLDivElement | null>(null);
  const loadingBarRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<IntroRevealRenderer | null>(null);
  const revealProgressRef = useRef(0);
  const revealTimeRef = useRef(0);
  const hasStartedRevealRef = useRef(false);
  const onRevealCompleteRef = useRef(onRevealComplete);
  onRevealCompleteRef.current = onRevealComplete;

  const [shouldWarmReveal, setShouldWarmReveal] = useState(false);
  const [rendererReady, setRendererReady] = useState(false);
  const [rendererFailed, setRendererFailed] = useState(false);
  const [isRevealing, setIsRevealing] = useState(false);
  const [unmounted, setUnmounted] = useState(false);

  // Trigger deferred WebGL2 reveal shader compilation once core loading crosses 30% so it finishes well before reveal start
  useEffect(() => {
    if (!shouldWarmReveal && (clamped >= 30 || hidden)) {
      setShouldWarmReveal(true);
    }
  }, [clamped, hidden, shouldWarmReveal]);

  // Lazily load and initialize the custom WebGL2 IntroRevealRenderer without blocking initial FCP/LCP/TBT
  useEffect(() => {
    if (unmounted || !shouldWarmReveal) return;
    const canvas = canvasRef.current;
    if (!canvas) {
      setRendererFailed(true);
      return;
    }

    let disposed = false;
    let instance: IntroRevealRenderer | null = null;
    let idleHandle = 0;
    let timeoutHandle = 0;

    const handleResize = () => {
      if (!instance) return;
      instance.resize();
      const t = revealProgressRef.current;
      const mouse = instance.getMouse();
      const aspect = instance.getAspect();
      instance.draw(t, revealTimeRef.current, mouse.x, mouse.y);

      if (t > 0 && t < 1) {
        const domState = computePictureFrameDomState(t, aspect, mouse.x, mouse.y);
        if (loadingUiRef.current) {
          loadingUiRef.current.style.clipPath = domState.clipPath;
        }
        const homeEl = document.getElementById('canvas-container');
        if (homeEl) {
          homeEl.style.transform =
            domState.sceneTransform === 'none' ? '' : domState.sceneTransform;
        }
      }
    };

    const initRenderer = () => {
      void import('../scene/IntroRevealRenderer')
        .then(({ createIntroRevealRenderer }) => {
          if (disposed || !canvasRef.current) return;
          instance = createIntroRevealRenderer(canvasRef.current, {
            presetId: 1,
            transparentBg: true,
          });
          rendererRef.current = instance;
          instance.resize();
          const mouse = instance.getMouse();
          instance.draw(revealProgressRef.current, revealTimeRef.current, mouse.x, mouse.y);
          window.addEventListener('resize', handleResize);
          setRendererReady(true);
        })
        .catch((err) => {
          if (disposed) return;
          console.error(err);
          setRendererFailed(true);
        });
    };

    if (hidden) {
      initRenderer();
    } else {
      const w = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      };
      if (typeof w.requestIdleCallback === 'function') {
        idleHandle = w.requestIdleCallback(initRenderer, { timeout: 600 });
      } else {
        timeoutHandle = window.setTimeout(initRenderer, 32);
      }
    }

    return () => {
      disposed = true;
      const w = window as Window & { cancelIdleCallback?: (id: number) => void };
      if (idleHandle) w.cancelIdleCallback?.(idleHandle);
      if (timeoutHandle) window.clearTimeout(timeoutHandle);
      window.removeEventListener('resize', handleResize);
      rendererRef.current = null;
      instance?.dispose();
    };
  }, [unmounted, shouldWarmReveal]);

  // Run the custom WebGL2 Wax-Sealed Envelope Slide-In & Polaroid Frame Rise reveal when loading completes
  useEffect(() => {
    if (!hidden || unmounted || hasStartedRevealRef.current) return;
    if (!rendererReady && !rendererFailed) return;

    const loadingEl = loadingRef.current;
    const loadingUi = loadingUiRef.current;
    const loadingBar = loadingBarRef.current;
    if (!loadingEl || !loadingUi) return;

    hasStartedRevealRef.current = true;
    const renderer = rendererRef.current;
    const homeEl = document.getElementById('canvas-container');

    let cancelled = false;
    let completed = false;
    let holdTimer = 0;
    let willChangeTimer = 0;
    let teardownTimer = 0;
    let rafId = 0;

    if (renderer) {
      // Short crisp beat after 100%, then Wax-Sealed Envelope slides up & opens to reveal the rising Polaroid
      holdTimer = window.setTimeout(() => {
        if (cancelled) return;

        // Keep #loading-ui (sunlit blush backdrop + <LoaderDoodles />) visible at opacity 1 behind
        // the sliding envelope, while clipping out the emerging Polaroid photo window hole!
        setIsRevealing(true);
        loadingEl.style.background = 'transparent';
        loadingEl.style.pointerEvents = 'none';
        loadingUi.style.willChange = 'clip-path';

        if (homeEl) {
          homeEl.style.willChange = 'transform';
          homeEl.style.transformOrigin = '50% 50%';
        }

        // Crisp exit for the centered LOADING text & progress bar only — doodles & blush paper stay visible
        if (loadingBar) {
          loadingBar.style.transition =
            'opacity 0.24s ease-out, transform 0.28s cubic-bezier(0.22, 1, 0.36, 1)';
          loadingBar.style.opacity = '0';
          loadingBar.style.transform = 'scale3d(0.95, 0.95, 1)';
        }

        let shaderTime = 0;
        const REVEAL_SEC = 2.35;
        let prevNow = 0;
        let lastClipPath = '';
        let lastSceneTransform = '';

        revealProgressRef.current = 0;
        revealTimeRef.current = 0;
        renderer.resize();
        const initialMouse = renderer.getMouse();
        renderer.draw(0, 0, initialMouse.x, initialMouse.y);

        const frame = (now: number) => {
          if (cancelled) return;
          if (prevNow === 0) {
            prevNow = now;
          }
          const maxDt = renderer.isSoftwareGl ? 0.18 : 0.06;
          const dtSec = Math.min(maxDt, Math.max(0.004, (now - prevNow) / 1000));
          prevNow = now;
          shaderTime += dtSec;

          const t = Math.min(1, Math.max(0, shaderTime / REVEAL_SEC));
          const mouse = renderer.getMouse();
          const aspect = renderer.getAspect();

          revealProgressRef.current = t;
          revealTimeRef.current = shaderTime;

          const domState = computePictureFrameDomState(t, aspect, mouse.x, mouse.y);
          if (domState.clipPath !== lastClipPath) {
            loadingUi.style.clipPath = domState.clipPath;
            lastClipPath = domState.clipPath;
          }
          if (homeEl && domState.sceneTransform !== lastSceneTransform) {
            homeEl.style.transform =
              domState.sceneTransform === 'none' ? '' : domState.sceneTransform;
            lastSceneTransform = domState.sceneTransform;
          }

          renderer.draw(t, shaderTime, mouse.x, mouse.y);

          if (t < 1) {
            if (renderer.isSoftwareGl) {
              renderer.afterDraw(() => {
                if (!cancelled) {
                  rafId = window.requestAnimationFrame(frame);
                }
              });
            } else {
              rafId = window.requestAnimationFrame(frame);
            }
          } else {
            completed = true;
            loadingEl.style.display = 'none';
            loadingUi.style.clipPath = '';
            loadingUi.style.willChange = '';
            if (homeEl) {
              homeEl.style.transform = '';
              homeEl.style.transformOrigin = '';
            }
            onRevealCompleteRef.current?.();
            willChangeTimer = window.setTimeout(() => {
              if (!cancelled && homeEl) {
                homeEl.style.willChange = '';
              }
            }, 120);
            // Allow the final transparent draw command to retire before deleting GL objects & unmounting
            const finishTeardown = () => {
              if (cancelled) return;
              rendererRef.current?.dispose();
              rendererRef.current = null;
              setUnmounted(true);
            };
            teardownTimer = window.setTimeout(finishTeardown, 220);
          }
        };

        rafId = window.requestAnimationFrame(frame);
      }, 160);
    } else {
      // Fallback only if WebGL 2 is genuinely unavailable
      loadingEl.style.pointerEvents = 'none';
      loadingEl.style.transition = 'opacity 0.65s ease-in-out';
      loadingEl.style.opacity = '0';
      if (homeEl) {
        homeEl.style.transform = '';
        homeEl.style.transformOrigin = '';
        homeEl.style.willChange = '';
      }
      holdTimer = window.setTimeout(() => {
        if (!cancelled) {
          completed = true;
          loadingEl.style.display = 'none';
          onRevealCompleteRef.current?.();
          setUnmounted(true);
        }
      }, 700);
    }

    return () => {
      cancelled = true;
      window.clearTimeout(holdTimer);
      window.clearTimeout(willChangeTimer);
      window.clearTimeout(teardownTimer);
      window.cancelAnimationFrame(rafId);
      if (!completed) {
        hasStartedRevealRef.current = false;
      }
      loadingUi.style.clipPath = '';
      loadingUi.style.willChange = '';
      if (homeEl) {
        homeEl.style.transform = '';
        homeEl.style.transformOrigin = '';
        homeEl.style.willChange = '';
      }
    };
  }, [hidden, rendererReady, rendererFailed, unmounted]);

  if (unmounted) return null;

  const displayPct = hidden ? 100 : clamped;

  return (
    <div
      id="loading"
      ref={loadingRef}
      aria-live="polite"
      className={`fixed inset-0 z-[999999] flex flex-col items-center justify-center overflow-hidden text-[#5a3454] ${
        isRevealing ? 'bg-transparent' : 'bg-[#f6d8e2]'
      } ${hidden ? 'pointer-events-none' : 'pointer-events-auto'}`}
    >
      <div
        id="loading-ui"
        ref={loadingUiRef}
        className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center overflow-hidden px-7"
        style={{ background: LOADING_BACKDROP_GRADIENT }}
      >
        {/* Randomly scattered full-screen studio & 3D-room sketchbook doodles */}
        <LoaderDoodles />

        {/* Centered clean LOADING + numeric progress + chamfered progress blade */}
        <div
          ref={loadingBarRef}
          className="relative z-10 flex w-[min(460px,calc(100vw-56px))] flex-col items-center"
        >
          {/* Header row: LOADING title + crisp numeric progress */}
          <div className="flex w-full items-baseline justify-between gap-4">
            <span className="hud-font-display text-[clamp(22px,3.2vw,34px)] leading-none font-bold tracking-[0.2em] text-[#5a3454]">
              LOADING
            </span>

            <span
              id="pct"
              className="hud-font-mono flex items-baseline text-[clamp(22px,3vw,32px)] leading-none font-bold tracking-[0.04em] text-[#5a3454] tabular-nums"
            >
              <span>{String(displayPct).padStart(2, '0')}</span>
              <span className="ml-0.5 text-[0.58em] font-semibold text-[#a63a50]">
                %
              </span>
            </span>
          </div>

          {/* Chamfered Cel-Shaded Progress Blade with gliding geometric diamond shuttle */}
          <div
            role="progressbar"
            aria-label="Loading"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={displayPct}
            className="relative mt-4 w-full"
          >
            {/* Soft dusty-rose cel drop plate */}
            <div
              aria-hidden="true"
              className="hud-bar-clip absolute inset-0 translate-x-[3px] translate-y-[3px] bg-[#c99db0]/85"
            />
            {/* Outer #5a3454 anime-ink frame */}
            <div className="hud-bar-clip relative bg-[#5a3454] p-[1.75px]">
              {/* Inner warm sunlit blush track */}
              <div className="hud-bar-clip relative h-[13px] w-full overflow-hidden bg-[#ffeef0]">
                <div
                  id="fill"
                  className="h-full w-full origin-left bg-gradient-to-r from-[#8f5777] via-[#b87391] to-[#d97789] will-change-transform"
                  style={{ transform: `scaleX(${displayPct / 100})` }}
                />
              </div>
            </div>

            {/* Gliding geometric diamond shuttle + lively sketching doodle buddy */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
              style={{ left: `${Math.max(1.5, Math.min(98.5, displayPct))}%` }}
            >
              {/* Hand-drawn pencil doodle idling & scribbling above the progress tip */}
              <div className="loader-progress-buddy absolute -top-[34px] left-1/2 h-8 w-8 -translate-x-[38%]">
                <svg
                  viewBox="0 0 44 44"
                  className="block h-full w-full drop-shadow-[0_1.5px_0_rgba(90,52,84,0.18)]"
                  fill="none"
                >
                  <path
                    d="M11 29L29 11L36 18L18 36L8 39L11 29Z"
                    fill="#fff1dc"
                    stroke="#5a3454"
                    strokeWidth="2.1"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M25 15L32 22M12 29L18 35"
                    stroke="#5a3454"
                    strokeWidth="1.8"
                  />
                  <path d="M9 38L13.5 36.8L10.2 33.5L9 38Z" fill="#a63a50" />
                  <path
                    d="M36 7V12M33.5 9.5H38.5"
                    stroke="#a63a50"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                  />
                </svg>
              </div>

              <svg
                viewBox="0 0 20 20"
                className="h-5 w-5 drop-shadow-[0_1px_0_rgba(90,52,84,0.22)]"
                fill="none"
              >
                <path
                  d="M10 2L18 10L10 18L2 10L10 2Z"
                  fill="#fff1dc"
                  stroke="#5a3454"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
                <path d="M10 6.5L13.5 10L10 13.5L6.5 10L10 6.5Z" fill="#a63a50" />
              </svg>
            </div>
          </div>
        </div>
      </div>

      <canvas
        id="reveal-canvas"
        ref={canvasRef}
        className="pointer-events-none absolute inset-0 z-20 block h-full w-full"
      />
    </div>
  );
}
