import { memo, useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import type { NavSection } from '../types/scene';
import { bedroomAudio } from '../scene/bedroomAudio';
import { computeExpDampAlpha } from '../utils/motionMath';

interface HudNavProps {
  activeSection: 'about' | 'works' | null;
  isPhoneOpen: boolean;
  isExploreActive: boolean;
  hideMobileUtilities?: boolean;
  onSelect: (section: NavSection) => void;
  onHome: () => void;
}

interface NavItemMeta {
  id: NavSection;
  label: string;
}

const NAV_ITEMS: NavItemMeta[] = [
  { id: 'explore', label: 'Explore' },
  { id: 'about', label: 'About' },
  { id: 'works', label: 'Works' },
  { id: 'contacts', label: 'Contacts' },
];

function EnMonogramMark({ compact = false }: { compact?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 42 28"
      className={compact ? 'h-4 w-6' : 'h-[22px] w-[34px]'}
      fill="none"
    >
      {/* Stylized architectural E */}
      <path
        d="M3 5H17.5V8.6H7.4V12.2H15.8V15.7H7.4V19.4H18V23H3V5Z"
        fill="currentColor"
      />
      {/* Crimson-berry slash accent on E middle bar */}
      <path d="M14.2 12.2H17.4L15.9 15.7H12.7L14.2 12.2Z" fill="#a63a50" />
      {/* Stylized architectural N */}
      <path
        d="M22.5 23V5H26.9L34.6 16.4V5H39V23H34.7L26.9 11.4V23H22.5Z"
        fill="currentColor"
      />
      {/* Corner highlight pip */}
      <path d="M35.5 5H39V8.5L35.5 5Z" fill="#d97789" />
    </svg>
  );
}

export const HudNav = memo(function HudNav({
  activeSection,
  isPhoneOpen,
  isExploreActive,
  hideMobileUtilities = false,
  onSelect,
  onHome,
}: HudNavProps) {
  const deckRef = useRef<HTMLDivElement | null>(null);
  const desktopUtilityRef = useRef<HTMLDivElement | null>(null);
  const mobileUtilityRef = useRef<HTMLDivElement | null>(null);
  const [musicSnap, setMusicSnap] = useState(() => bedroomAudio.getMusicSnapshot());
  const [showVolumeBar, setShowVolumeBar] = useState(false);
  const lastAudibleVolRef = useRef(0.78);

  useEffect(() => {
    const sync = () => {
      const next = bedroomAudio.getMusicSnapshot();
      setMusicSnap(next);
      if (next.volume > 0.02) {
        lastAudibleVolRef.current = next.volume;
      }
    };
    sync();
    return bedroomAudio.subscribeMusic(sync);
  }, []);

  useEffect(() => {
    if (!showVolumeBar) return;
    const handleOutsidePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (desktopUtilityRef.current?.contains(target)) return;
      if (mobileUtilityRef.current?.contains(target)) return;
      setShowVolumeBar(false);
    };
    window.addEventListener('pointerdown', handleOutsidePointerDown);
    return () => window.removeEventListener('pointerdown', handleOutsidePointerDown);
  }, [showVolumeBar]);

  const effectiveVolume = musicSnap.isMuted ? 0 : musicSnap.volume;
  const isSilent = musicSnap.isMuted || effectiveVolume <= 0.01;

  const toggleVolumeBar = () => {
    setShowVolumeBar((prev) => !prev);
  };

  const toggleQuickMute = () => {
    bedroomAudio.toggleMute();
  };

  const updateVolumeFromClientY = (trackEl: HTMLElement, clientY: number) => {
    const rect = trackEl.getBoundingClientRect();
    if (rect.height <= 0) return;
    const ratio = Math.max(0, Math.min(1, (rect.bottom - clientY) / rect.height));
    if (ratio <= 0.01) {
      bedroomAudio.setUserVolume(0);
    } else {
      bedroomAudio.setUserVolume(ratio);
    }
  };

  const renderDraggableVolumePopover = (compact = false) => {
    const pct = Math.round(effectiveVolume * 100);
    return (
      <aside
        aria-label="Music volume control"
        className={`pointer-events-auto flex flex-col items-center rounded-xl border-[1.5px] border-[#5c283b] bg-[#faf5ed]/[0.97] text-[#4a1c2d] shadow-[4px_4px_0_#6e2a3f] ${
          compact ? 'w-10 px-1.5 py-2' : 'w-11 px-1.5 py-2.5'
        }`}
      >
        <div className="flex flex-col items-center gap-2">
          <span className="text-center font-mono text-[10px] font-semibold text-[#5e3848] tabular-nums">
            {pct}%
          </span>

          <div
            role="slider"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="Adjust music volume"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              updateVolumeFromClientY(e.currentTarget, e.clientY);
            }}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
              e.stopPropagation();
              updateVolumeFromClientY(e.currentTarget, e.clientY);
            }}
            onPointerUp={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
              e.stopPropagation();
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
                e.preventDefault();
                bedroomAudio.setUserVolume(Math.max(0, effectiveVolume - 0.05));
              } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
                e.preventDefault();
                bedroomAudio.setUserVolume(Math.min(1, effectiveVolume + 0.05));
              }
            }}
            className={`relative flex w-6 cursor-pointer touch-none justify-center select-none focus:outline-none ${
              compact ? 'h-24' : 'h-28'
            }`}
          >
            <div className="relative h-full w-2 overflow-hidden rounded-full border border-[#5c283b]/25 bg-[#e8d9ce]">
              <div
                className="absolute inset-x-0 bottom-0 rounded-full bg-gradient-to-t from-[#8a2e46] to-[#b84a62]"
                style={{ height: `${pct}%` }}
              />
            </div>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 h-3.5 w-3.5 -translate-x-1/2 translate-y-1/2 rounded-full border-[1.75px] border-[#5c283b] bg-[#faf5ed] shadow-[1px_1px_0_#6e2a3f]"
              style={{ bottom: `${pct}%` }}
            />
          </div>

          <button
            type="button"
            onClick={toggleQuickMute}
            aria-label={isSilent ? 'Unmute music' : 'Mute music'}
            title={isSilent ? 'Unmute' : 'Mute'}
            className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-[#4a1c2d] transition-colors hover:bg-[#5c283b]/10"
          >
            {isSilent ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </aside>
    );
  };

  const isItemSelected = (id: NavSection): boolean => {
    if (id === 'contacts') return isPhoneOpen;
    if (id === 'explore') return isExploreActive;
    if (id === 'about') return !isExploreActive && activeSection === 'about';
    if (id === 'works') return !isExploreActive && activeSection === 'works';
    return false;
  };

  useEffect(() => {
    let rafId = 0;
    let disposed = false;
    let lastTransform = '';
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(min-width: 640px)') : null;
    let isDesktopTilt = mq ? mq.matches : true;

    const onMqChange = (e: MediaQueryListEvent) => {
      isDesktopTilt = e.matches;
      if (!isDesktopTilt && rafId !== 0) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };
    mq?.addEventListener?.('change', onMqChange);

    const gaze = { rx: 0, ry: 0, targetRx: 0, targetRy: 0 };
    let lastTiltTs = performance.now();

    const scheduleTick = () => {
      if (disposed || rafId !== 0 || document.hidden || !isDesktopTilt || !deckRef.current) return;
      lastTiltTs = performance.now();
      rafId = requestAnimationFrame(animate);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!isDesktopTilt) return;
      const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      gaze.targetRy = nx * 4.5;
      gaze.targetRx = -ny * 3.8;
      scheduleTick();
    };

    const onPointerLeave = () => {
      if (!isDesktopTilt) return;
      gaze.targetRx = 0;
      gaze.targetRy = 0;
      scheduleTick();
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave);

    function animate(now: number) {
      rafId = 0;
      if (disposed || document.hidden || !isDesktopTilt) return;
      const el = deckRef.current;
      if (!el) return;

      const dtSec = Math.min(0.05, Math.max(0.001, (now - lastTiltTs) / 1000));
      lastTiltTs = now;
      const alpha = computeExpDampAlpha(5.65, dtSec);

      const dx = gaze.targetRx - gaze.rx;
      const dy = gaze.targetRy - gaze.ry;
      if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) {
        gaze.rx = gaze.targetRx;
        gaze.ry = gaze.targetRy;
      } else {
        gaze.rx += dx * alpha;
        gaze.ry += dy * alpha;
        rafId = requestAnimationFrame(animate);
      }

      const nextTransform = `rotateX(${gaze.rx.toFixed(2)}deg) rotateY(${gaze.ry.toFixed(2)}deg)`;
      if (nextTransform !== lastTransform) {
        lastTransform = nextTransform;
        el.style.transform = nextTransform;
      }
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      mq?.removeEventListener?.('change', onMqChange);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerleave', onPointerLeave);
    };
  }, []);

  const stopProp = (e: SyntheticEvent) => {
    e.stopPropagation();
  };

  return (
    <>
      {/* ================================================================= */}
      {/* DESKTOP TOP-LEFT EN BRAND ICON (>= 640px)                         */}
      {/* ================================================================= */}
      <div
        onPointerDown={stopProp}
        onPointerUp={stopProp}
        onWheel={stopProp}
        className="pointer-events-none fixed top-5 left-5 z-30 hidden sm:block md:top-6 md:left-7"
      >
        <button
          type="button"
          onClick={onHome}
          aria-label="EN Home"
          title="Return to bedroom overview"
          className="group pointer-events-auto relative cursor-pointer border-0 bg-transparent p-0 transition-transform duration-200 hover:-translate-y-0.5 active:translate-y-0 focus:outline-none"
        >
          {/* Warm Cel-Shaded Offset Drop Plate */}
          <span
            aria-hidden="true"
            className="hud-bar-clip pointer-events-none absolute inset-0 translate-x-[3.5px] translate-y-[3.5px] bg-[#6e2a3f]/85 transition-colors duration-200 group-hover:bg-[#b84a62]"
          />

          {/* Outer Anime Berry-Ink Cut Frame */}
          <span className="hud-bar-clip relative block bg-[#5c283b] p-[1.75px] transition-colors duration-200 group-hover:bg-[#8a2e46]">
            {/* Inner Chamfered Cream Emblem Face */}
            <span className="hud-bar-clip relative flex h-11 min-w-[56px] items-center justify-center bg-[#faf5ed] px-3 text-[#4a1c2d] transition-colors duration-200 group-hover:bg-[#fff9f3] group-hover:text-[#7a243b]">
              <EnMonogramMark />
            </span>
          </span>
        </button>
      </div>

      {/* ================================================================= */}
      {/* DESKTOP TOP-RIGHT UTILITY STRIP: AUDIO VOLUME                     */}
      {/* ================================================================= */}
      <div
        ref={desktopUtilityRef}
        onPointerDown={stopProp}
        onPointerUp={stopProp}
        onWheel={stopProp}
        className="pointer-events-none fixed top-5 right-5 z-30 hidden flex-col items-end gap-2.5 sm:flex md:top-6 md:right-7"
      >
        <div className="pointer-events-auto flex items-center gap-2.5">
          {/* Adjustable Sound Volume Trigger (keeps original cream/plum color) */}
          <button
            type="button"
            onClick={toggleVolumeBar}
            aria-label="Adjust speaker volume"
            aria-expanded={showVolumeBar}
            title="Adjust speaker volume"
            className="group relative cursor-pointer border-0 bg-transparent p-0 transition-transform duration-200 hover:-translate-y-0.5 active:translate-y-0 focus:outline-none"
          >
            <span
              aria-hidden="true"
              className="hud-bar-clip pointer-events-none absolute inset-0 translate-x-[3px] translate-y-[3px] bg-[#6e2a3f]/85 transition-colors duration-200 group-hover:bg-[#b84a62]"
            />
            <span className="hud-bar-clip relative block bg-[#5c283b] p-[1.75px] transition-colors duration-200 group-hover:bg-[#8a2e46]">
              <span className="hud-bar-clip relative flex h-10 w-10 items-center justify-center bg-[#faf5ed] text-[#4a1c2d] transition-colors duration-200 group-hover:bg-[#fff9f3] group-hover:text-[#7a243b]">
                {isSilent ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </span>
            </span>
          </button>
        </div>

        {/* Draggable Music Volume Bar Popover directly below */}
        {showVolumeBar && renderDraggableVolumePopover(false)}
      </div>

      {/* ================================================================= */}
      {/* MOBILE COMPACT UTILITY BUTTONS (< 640px)                          */}
      {/* ================================================================= */}
      {!hideMobileUtilities && (
        <div
          ref={mobileUtilityRef}
          onPointerDown={stopProp}
          onPointerUp={stopProp}
          onWheel={stopProp}
          style={{
            top: 'calc(max(0.5rem, env(safe-area-inset-top)) + 3.5rem)',
            right: 'max(0.625rem, env(safe-area-inset-right))',
          }}
          className="pointer-events-auto fixed z-20 flex flex-col items-end gap-2 sm:hidden"
        >
          <button
            type="button"
            onClick={toggleVolumeBar}
            aria-label="Adjust speaker volume"
            aria-expanded={showVolumeBar}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[7px] border-[1.5px] border-[#5c283b] bg-[#faf5ed]/[0.97] text-[#4a1c2d] shadow-[0_2px_0_#8a2e46] active:scale-95"
          >
            {isSilent ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>

          {showVolumeBar && renderDraggableVolumePopover(true)}
        </div>
      )}

      <header
        id="hud-nav"
        onPointerDown={stopProp}
        onPointerUp={stopProp}
        onWheel={stopProp}
        className="pointer-events-none fixed inset-x-0 top-0 z-30 sm:inset-x-auto sm:top-1/2 sm:left-5 sm:-translate-y-1/2 md:left-7"
      >
        {/* ================================================================= */}
        {/* DESKTOP LEFT-SIDE CHAMFERED ANIME BLADE MENU (>= 640px)           */}
        {/* ================================================================= */}
        <div className="hud-perspective-stage hidden sm:block">
          <nav
            ref={deckRef}
            aria-label="Primary Navigation"
            role="tablist"
            aria-orientation="vertical"
            className="hud-tilt-deck pointer-events-auto relative flex flex-col gap-3.5"
          >
            {NAV_ITEMS.map((item) => {
              const isSelected = isItemSelected(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected ? 'true' : 'false'}
                  onClick={() => onSelect(item.id)}
                  className="hud-blade-btn group relative cursor-pointer border-0 bg-transparent p-0 text-left focus:outline-none"
                >
                  {/* Warm Cel-Shaded Offset Drop Plate */}
                  <span
                    aria-hidden="true"
                    className={`hud-blade-clip pointer-events-none absolute inset-0 translate-x-[4px] translate-y-[4px] transition-colors duration-200 ${
                      isSelected
                        ? 'bg-[#d97789]'
                        : 'bg-[#6e2a3f]/85 group-hover:bg-[#b84a62]'
                    }`}
                  />

                  {/* Outer Anime Berry-Ink Cut Frame (1.5px chamfered border) */}
                  <span
                    className={`hud-blade-clip relative block p-[1.75px] transition-colors duration-200 ${
                      isSelected
                        ? 'bg-[#4a1c2d]'
                        : 'bg-[#5c283b] group-hover:bg-[#8a2e46]'
                    }`}
                  >
                    {/* Inner Chamfered Blade Surface */}
                    <span
                      className={`hud-blade-clip relative flex min-w-[168px] items-center justify-between px-5 py-3 transition-colors duration-200 ${
                        isSelected
                          ? 'bg-gradient-to-r from-[#8a2e46] to-[#a63a50] text-[#faf5ed]'
                          : 'bg-[#faf5ed] text-[#4a1c2d] group-hover:bg-[#fff9f3] group-hover:text-[#7a243b]'
                      }`}
                    >
                      <span className="hud-font-display text-[20px] leading-none font-bold tracking-[-0.02em]">
                        {item.label}
                      </span>

                      {/* Corner Targeting Reticle Bracket */}
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none h-2.5 w-2.5 border-r-[1.75px] border-b-[1.75px] transition-colors ${
                          isSelected
                            ? 'border-[#f3d5b5]'
                            : 'border-[#b84a62]/55 group-hover:border-[#a63a50]'
                        }`}
                      />
                    </span>
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* ================================================================= */}
        {/* MOBILE TOP CHAMFERED ANIME COMMAND DECK (< 640px)                 */}
        {/* ================================================================= */}
        <div
          style={{
            paddingTop: 'max(0.5rem, env(safe-area-inset-top))',
            paddingLeft: 'max(0.625rem, env(safe-area-inset-left))',
            paddingRight: 'max(0.625rem, env(safe-area-inset-right))',
          }}
          className="pointer-events-auto sm:hidden"
        >
          <nav
            aria-label="Primary Navigation"
            className="relative flex items-center gap-1.5 overflow-hidden rounded-[8px] border-[1.5px] border-[#5c283b] bg-[#faf5ed]/[0.97] p-1.5 shadow-[0_3px_0_#8a2e46,0_10px_24px_rgba(74,28,45,0.22)]"
          >
            {/* Mobile Top-Left EN Icon */}
            <button
              type="button"
              onClick={onHome}
              aria-label="EN Home"
              className="hud-bar-clip flex h-8 shrink-0 cursor-pointer items-center justify-center bg-[#5c283b] p-[1.5px] text-[#4a1c2d] active:scale-95 focus:outline-none"
            >
              <span className="hud-bar-clip flex h-full items-center justify-center bg-[#fff5eb] px-2">
                <EnMonogramMark compact />
              </span>
            </button>

            <div
              role="tablist"
              aria-label="Primary Sections"
              className="grid flex-1 grid-cols-4 gap-1"
            >
              {NAV_ITEMS.map((item) => {
                const isSelected = isItemSelected(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected ? 'true' : 'false'}
                    onClick={() => onSelect(item.id)}
                    className={`hud-mobile-skew-clip relative flex cursor-pointer items-center justify-center py-2 transition-colors duration-150 select-none focus:outline-none ${
                      isSelected
                        ? 'bg-gradient-to-r from-[#8a2e46] to-[#a63a50] text-[#faf5ed]'
                        : 'bg-[#f0e4d8]/80 text-[#4a1c2d] active:bg-[#e5d2c2]'
                    }`}
                  >
                    <span className="hud-font-display text-[13px] leading-tight font-bold tracking-[-0.01em]">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </nav>
        </div>
      </header>
    </>
  );
});
