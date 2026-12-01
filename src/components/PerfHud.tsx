import { memo, useEffect, useState } from 'react';
import type { PerfMetrics } from '../types/scene';

export type PerfMetricsSubscribe = (listener: (metrics: PerfMetrics) => void) => () => void;

interface PerfHudProps {
  subscribe: PerfMetricsSubscribe;
  visible: boolean;
}

const INITIAL_METRICS: PerfMetrics = {
  fps: 60,
  cpu: 0,
  frameMs: 16.7,
};

export const PerfHud = memo(function PerfHud({ subscribe, visible }: PerfHudProps) {
  const [metrics, setMetrics] = useState<PerfMetrics>(INITIAL_METRICS);

  useEffect(() => {
    if (!visible) return;
    return subscribe(setMetrics);
  }, [subscribe, visible]);

  if (!visible) return null;

  const fpsColor =
    metrics.fps >= 45
      ? 'bg-[#2f855a]'
      : metrics.fps >= 25
        ? 'bg-[#c07a1c]'
        : 'bg-[#a63a50]';

  const cpuColor =
    metrics.cpu <= 50
      ? 'text-[#4a1c2d]'
      : metrics.cpu <= 80
        ? 'text-[#9c5a10]'
        : 'text-[#a63a50]';

  return (
    <aside
      aria-label="Performance metrics"
      title={`Frame time: ${metrics.frameMs.toFixed(1)} ms`}
      className="pointer-events-none fixed right-[max(0.75rem,env(safe-area-inset-right))] bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-20 select-none sm:right-5 sm:bottom-5 md:right-7 md:bottom-6"
    >
      <div className="relative">
        {/* Warm Cel-Shaded Offset Drop Plate */}
        <span
          aria-hidden="true"
          className="hud-bar-clip pointer-events-none absolute inset-0 translate-x-[2.5px] translate-y-[2.5px] bg-[#6e2a3f]/80"
        />

        {/* Outer Anime Berry-Ink Cut Frame */}
        <div className="hud-bar-clip relative bg-[#5c283b] p-[1.5px]">
          {/* Inner Chamfered Cream Badge */}
          <div className="hud-bar-clip hud-font-mono flex items-center gap-2.5 bg-[#faf5ed]/[0.97] px-2.5 py-1.5 text-[11px] leading-none font-semibold text-[#4a1c2d] sm:gap-3 sm:px-3 sm:py-1.5 sm:text-[11.5px]">
            <div className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${fpsColor}`}
              />
              <span className="text-[9.5px] font-bold tracking-wider text-[#8a5d6e] uppercase sm:text-[10px]">
                FPS
              </span>
              <span className="min-w-[3ch] text-right tabular-nums">{metrics.fps}</span>
            </div>

            <span aria-hidden="true" className="h-3 w-px bg-[#5c283b]/20" />

            <div className="flex items-center gap-1.5">
              <span className="text-[9.5px] font-bold tracking-wider text-[#8a5d6e] uppercase sm:text-[10px]">
                CPU
              </span>
              <span className={`min-w-[3ch] text-right tabular-nums ${cpuColor}`}>
                {metrics.cpu}%
              </span>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
});
