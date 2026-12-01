import { memo, useEffect, useRef, type SyntheticEvent } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface AboutBookNavHudProps {
  visible: boolean;
  page: number;
  totalPages: number;
  onTurnPage: (direction: 'prev' | 'next') => void;
}

export const AboutBookNavHud = memo(function AboutBookNavHud({
  visible,
  page,
  totalPages,
  onTurnPage,
}: AboutBookNavHudProps) {
  const safeTotal = Math.max(1, totalPages);
  const lastShownPageRef = useRef(1);
  if (page >= 1) {
    lastShownPageRef.current = Math.min(safeTotal, page);
  }
  const safePage = Math.max(
    1,
    Math.min(safeTotal, page >= 1 ? page : lastShownPageRef.current),
  );
  const canPrev = safePage > 1;
  const canNext = safePage < safeTotal;

  useEffect(() => {
    if (!visible) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase() || '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === 'ArrowLeft' && canPrev) {
        e.preventDefault();
        onTurnPage('prev');
      } else if (e.key === 'ArrowRight' && canNext) {
        e.preventDefault();
        onTurnPage('next');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [visible, canPrev, canNext, onTurnPage]);

  const stopProp = (e: SyntheticEvent) => {
    e.stopPropagation();
  };

  return (
    <nav
      aria-label="Diary page navigation"
      aria-hidden={!visible}
      onPointerDown={visible ? stopProp : undefined}
      onPointerUp={visible ? stopProp : undefined}
      onWheel={visible ? stopProp : undefined}
      className={`fixed bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+2.75rem)] left-1/2 z-30 -translate-x-1/2 select-none sm:bottom-5 md:bottom-6 ${
        visible ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
    >
      <div
        className={`about-book-nav-tray relative ${
          visible ? 'about-book-nav-tray--visible' : ''
        }`}
      >
        {/* Warm Cel-Shaded Offset Drop Plate */}
        <span
          aria-hidden="true"
          className="hud-bar-clip pointer-events-none absolute inset-0 translate-x-[3px] translate-y-[3px] bg-[#6e2a3f]/85"
        />

        {/* Outer Anime Berry-Ink Cut Frame */}
        <div className="hud-bar-clip relative bg-[#5c283b] p-[1.5px]">
          {/* Inner Chamfered Cream Control Bar */}
          <div className="hud-bar-clip flex items-center gap-1 bg-[#faf5ed]/[0.97] p-1 text-[#4a1c2d] sm:gap-1.5">
            <button
              type="button"
              tabIndex={visible ? 0 : -1}
              disabled={!visible || !canPrev}
              onClick={() => onTurnPage('prev')}
              aria-label="Previous diary page"
              className={`hud-bar-clip flex h-9 shrink-0 items-center gap-1 px-3 text-[12px] font-bold tracking-[0.02em] whitespace-nowrap transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8a2e46] sm:h-10 sm:px-4 sm:text-[13px] ${
                canPrev
                  ? 'cursor-pointer bg-transparent text-[#4a1c2d] hover:bg-[#8a2e46] hover:text-[#faf5ed] active:bg-[#7a243b]'
                  : 'cursor-not-allowed text-[#4a1c2d]/35'
              }`}
            >
              <ChevronLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Prev</span>
            </button>

            <span aria-hidden="true" className="h-4 w-px bg-[#5c283b]/20" />

            <span
              aria-live={visible ? 'polite' : 'off'}
              aria-atomic="true"
              className="hud-font-mono px-2 text-[11px] font-bold tracking-[0.06em] whitespace-nowrap text-[#6b4858] tabular-nums sm:px-2.5 sm:text-[12px]"
            >
              {String(safePage).padStart(2, '0')} / {String(safeTotal).padStart(2, '0')}
            </span>

            <span aria-hidden="true" className="h-4 w-px bg-[#5c283b]/20" />

            <button
              type="button"
              tabIndex={visible ? 0 : -1}
              disabled={!visible || !canNext}
              onClick={() => onTurnPage('next')}
              aria-label="Next diary page"
              className={`hud-bar-clip flex h-9 shrink-0 items-center gap-1 px-3 text-[12px] font-bold tracking-[0.02em] whitespace-nowrap transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8a2e46] sm:h-10 sm:px-4 sm:text-[13px] ${
                canNext
                  ? 'cursor-pointer bg-transparent text-[#4a1c2d] hover:bg-[#8a2e46] hover:text-[#faf5ed] active:bg-[#7a243b]'
                  : 'cursor-not-allowed text-[#4a1c2d]/35'
              }`}
            >
              <span>Next</span>
              <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </nav>
  );
});
