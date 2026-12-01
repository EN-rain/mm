import { memo, useEffect, useState, type ReactNode } from 'react';
import { Eye } from 'lucide-react';

interface VisitorCounterHudProps {
  visible: boolean;
  topSlot?: ReactNode;
}

const FALLBACK_STORAGE_KEY = 'portfolio_visitor_count_v1';
const BASELINE_VISITOR_SEED = 2545;
const SIMULATED_VISIT_MIN_MS = 18000;
const SIMULATED_VISIT_MAX_MS = 34000;

// Ensures React StrictMode double-mounts only record one visit per page load
let visitRequestPromise: Promise<number> | null = null;

function persistFallbackCount(next: number) {
  try {
    window.localStorage.setItem(FALLBACK_STORAGE_KEY, String(next));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function recordPageVisit(): Promise<number> {
  if (!visitRequestPromise) {
    visitRequestPromise = (async () => {
      try {
        const res = await fetch('/api/visitors', {
          method: 'POST',
          headers: { Accept: 'application/json' },
        });
        if (res.ok) {
          const data = (await res.json()) as { count?: unknown };
          if (typeof data?.count === 'number' && Number.isFinite(data.count)) {
            const next = Math.floor(data.count);
            persistFallbackCount(next);
            return next;
          }
        }
      } catch {
        // Fall through to local persistence fallback
      }

      try {
        const raw = window.localStorage.getItem(FALLBACK_STORAGE_KEY);
        const prev = raw ? Number.parseInt(raw, 10) : BASELINE_VISITOR_SEED;
        const safePrev =
          Number.isFinite(prev) && prev >= BASELINE_VISITOR_SEED ? prev : BASELINE_VISITOR_SEED;
        const next = safePrev + 1;
        persistFallbackCount(next);
        return next;
      } catch {
        return BASELINE_VISITOR_SEED + 1;
      }
    })();
  }
  return visitRequestPromise;
}

interface CountRollState {
  current: number;
  previous: number;
  rollId: number;
}

export const VisitorCounterHud = memo(function VisitorCounterHud({
  visible,
  topSlot,
}: VisitorCounterHudProps) {
  const [targetInitialCount, setTargetInitialCount] = useState<number | null>(null);
  const [rollState, setRollState] = useState<CountRollState | null>(null);
  const [isRolling, setIsRolling] = useState(false);

  useEffect(() => {
    let active = true;
    void recordPageVisit().then((nextCount) => {
      if (!active) return;
      setTargetInitialCount(nextCount);
      setRollState((prev) =>
        prev ?? {
          current: Math.max(BASELINE_VISITOR_SEED, nextCount - 1),
          previous: Math.max(BASELINE_VISITOR_SEED, nextCount - 1),
          rollId: 0,
        },
      );
    });
    return () => {
      active = false;
    };
  }, []);

  // Automatically clear the transient exiting digit once the upward roll finishes
  useEffect(() => {
    if (!rollState || rollState.rollId === 0 || rollState.current <= rollState.previous) {
      setIsRolling(false);
      return;
    }

    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      setIsRolling(false);
      return;
    }

    setIsRolling(true);
    const doneId = window.setTimeout(() => {
      setIsRolling(false);
    }, 450);

    return () => {
      window.clearTimeout(doneId);
    };
  }, [rollState]);

  // Once the HUD becomes visible, animate the user's own arrival (+1) and
  // schedule occasional subtle simulated new visits while the tab is active.
  useEffect(() => {
    if (!visible || targetInitialCount === null) return;

    let cancelled = false;
    let initialTimerId = 0;
    let simulatedTimerId = 0;

    const scheduleNextSimulatedVisit = () => {
      if (cancelled) return;
      const delayMs =
        SIMULATED_VISIT_MIN_MS +
        Math.floor(Math.random() * (SIMULATED_VISIT_MAX_MS - SIMULATED_VISIT_MIN_MS));
      simulatedTimerId = window.setTimeout(() => {
        if (cancelled) return;
        if (!document.hidden) {
          setRollState((prev) => {
            if (!prev) return prev;
            const next = prev.current + 1;
            persistFallbackCount(next);
            return {
              previous: prev.current,
              current: next,
              rollId: prev.rollId + 1,
            };
          });
        }
        scheduleNextSimulatedVisit();
      }, delayMs);
    };

    initialTimerId = window.setTimeout(() => {
      if (cancelled) return;
      setRollState((prev) => {
        if (!prev || prev.current >= targetInitialCount) return prev;
        return {
          previous: prev.current,
          current: targetInitialCount,
          rollId: prev.rollId + 1,
        };
      });
      scheduleNextSimulatedVisit();
    }, 650);

    return () => {
      cancelled = true;
      window.clearTimeout(initialTimerId);
      window.clearTimeout(simulatedTimerId);
    };
  }, [visible, targetInitialCount]);

  if (!visible || rollState === null) return null;

  const currentStr = rollState.current.toLocaleString('en-US');
  const previousStr = rollState.previous.toLocaleString('en-US');
  const maxLen = Math.max(currentStr.length, previousStr.length);
  const currChars = currentStr.padStart(maxLen, ' ').split('');
  const prevChars = previousStr.padStart(maxLen, ' ').split('');
  const showRollAnim = isRolling && rollState.rollId > 0 && rollState.current > rollState.previous;

  return (
    <aside
      aria-label="Visitor count"
      className="pointer-events-none fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-[max(0.75rem,env(safe-area-inset-left))] z-20 flex flex-col items-start gap-2.5 select-none sm:bottom-5 sm:left-5 md:bottom-6 md:left-7"
    >
      {topSlot}
      <div className="relative">
        {/* Warm Cel-Shaded Offset Drop Plate */}
        <span
          aria-hidden="true"
          className="hud-bar-clip pointer-events-none absolute inset-0 translate-x-[2.5px] translate-y-[2.5px] bg-[#6e2a3f]/80"
        />

        {/* Outer Anime Berry-Ink Cut Frame */}
        <div className="hud-bar-clip relative bg-[#5c283b] p-[1.5px]">
          {/* Inner Chamfered Cream Badge */}
          <div className="hud-bar-clip hud-font-mono flex items-center gap-1.5 bg-[#faf5ed]/[0.97] px-2.5 py-1.5 text-[11px] leading-none font-semibold text-[#4a1c2d] sm:gap-2 sm:px-3 sm:py-1.5 sm:text-[11.5px]">
            <Eye
              key={`eye-${rollState.rollId}`}
              className={`h-3.5 w-3.5 shrink-0 text-[#a63a50] ${showRollAnim ? 'visitor-eye-bump' : ''}`}
              aria-hidden="true"
            />
            <span
              aria-live="polite"
              aria-atomic="true"
              className="inline-flex items-center tabular-nums"
            >
              {currChars.map((ch, idx) => {
                if (ch === ' ') return null;
                const prevCh = prevChars[idx];
                const changed = showRollAnim && prevCh !== ch;
                const posFromRight = maxLen - idx;

                if (!changed) {
                  return (
                    <span
                      key={`slot-${posFromRight}`}
                      className="inline-flex h-[1.2em] items-center justify-center leading-none"
                    >
                      {ch}
                    </span>
                  );
                }

                return (
                  <span
                    key={`slot-${posFromRight}`}
                    className="relative inline-flex h-[1.2em] items-center justify-center overflow-hidden leading-none"
                  >
                    {/* Invisible spacer preserves exact character width */}
                    <span aria-hidden="true" className="invisible inline-block leading-none">
                      {ch}
                    </span>
                    {prevCh && prevCh !== ' ' && (
                      <span
                        key={`exit-${posFromRight}-${rollState.rollId}`}
                        aria-hidden="true"
                        className="visitor-digit-exit-up absolute inset-0 flex items-center justify-center leading-none"
                      >
                        {prevCh}
                      </span>
                    )}
                    <span
                      key={`enter-${posFromRight}-${rollState.rollId}`}
                      className="visitor-digit-enter-up absolute inset-0 flex items-center justify-center leading-none"
                    >
                      {ch}
                    </span>
                  </span>
                );
              })}
            </span>
            <span className="text-[10px] font-bold tracking-wider text-[#8a5d6e] uppercase">
              visitors
            </span>
          </div>
        </div>
      </div>
    </aside>
  );
});

