import { useEffect, useState, useSyncExternalStore } from 'react';
import { ExternalLink } from 'lucide-react';
import { triggerAnchorNavigation } from '../../config/contacts';
import { GITHUB_WIDGET_RECT } from '../../scene/desktopLayout';
import {
  ensureLiveGithubContributions,
  getGithubContributionsSnapshot,
  GITHUB_LEVEL_COLORS,
  subscribeGithubContributions,
  type ContributionDayCell,
} from './githubContributionsData';

const GITHUB_ICON_PATH =
  'M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12';

export function DesktopGithubWidget() {
  const snap = useSyncExternalStore(
    subscribeGithubContributions,
    getGithubContributionsSnapshot,
    getGithubContributionsSnapshot,
  );
  const [hoveredCell, setHoveredCell] = useState<ContributionDayCell | null>(null);

  useEffect(() => {
    ensureLiveGithubContributions();
  }, []);

  return (
    <aside
      aria-label="GitHub 1-year contributions widget"
      style={{
        left: `${GITHUB_WIDGET_RECT.x}px`,
        top: `${GITHUB_WIDGET_RECT.y}px`,
        width: `${GITHUB_WIDGET_RECT.w}px`,
        height: `${GITHUB_WIDGET_RECT.h}px`,
        touchAction: 'none',
      }}
      onDragStart={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onMouseLeave={() => setHoveredCell(null)}
      className="absolute z-10 box-border overflow-clip rounded-xl border border-white/12 bg-[#141821]/[0.95] px-3.5 py-2.5 text-zinc-100 shadow-[0_14px_32px_rgba(0,0,0,0.45)] select-none"
    >
      {/* Header: GitHub icon + @EN-rain + full year contribution count + Profile link */}
      <div className="flex h-[20px] items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <svg
            viewBox="0 0 24 24"
            className="h-4 w-4 shrink-0 fill-zinc-100"
            aria-hidden="true"
          >
            <path d={GITHUB_ICON_PATH} />
          </svg>
          <span className="truncate text-[11.5px] leading-none font-semibold text-zinc-100">
            @{snap.username}
          </span>
          <span aria-hidden="true" className="text-[10px] text-zinc-500">
            ·
          </span>
          <span className="shrink-0 text-[10.5px] leading-none text-zinc-400 tabular-nums">
            {snap.totalLastYear} contributions in {snap.year} (Jan – Dec)
          </span>
        </div>

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => triggerAnchorNavigation(snap.profileUrl)}
          aria-label={`Open @${snap.username} on GitHub`}
          title={`Open github.com/${snap.username}`}
          className="inline-flex h-[20px] shrink-0 cursor-pointer items-center gap-1 rounded-md border border-white/10 bg-white/[0.06] px-2 text-[9.5px] leading-none font-medium text-zinc-200 transition-colors hover:bg-white/12 hover:text-white focus:outline-none"
        >
          <span>Profile</span>
          <ExternalLink className="h-2.5 w-2.5 text-zinc-400" aria-hidden="true" />
        </button>
      </div>

      {/* All 12 Month labels (Jan .. Dec) aligned to 53 week columns (8px column pitch: 6px cell + 2px gap) */}
      <div
        aria-hidden="true"
        className="relative mt-2 ml-[24px] h-3 w-[422px] text-[9px] leading-none font-medium text-zinc-400"
      >
        {snap.monthTicks.map((tick) => (
          <span
            key={`${tick.label}-${tick.weekIndex}`}
            style={{ left: `${tick.weekIndex * 8}px` }}
            className="absolute top-0 whitespace-nowrap"
          >
            {tick.label}
          </span>
        ))}
      </div>

      {/* All 7 day-of-week labels (Sun .. Sat) + 53 weeks x 7 days (Jan to Dec) heatmap grid */}
      <div className="mt-1 flex items-start">
        <div
          aria-hidden="true"
          className="flex h-[54px] w-[24px] shrink-0 flex-col gap-[2px] text-[6.5px] leading-none font-medium text-zinc-400"
        >
          {(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const).map((day) => (
            <span key={day} className="flex h-[6px] items-center">
              {day}
            </span>
          ))}
        </div>

        <div
          role="grid"
          aria-label="Jan to Dec GitHub contribution activity"
          className="flex items-center gap-[2px]"
        >
          {snap.weeks.map((week, wIdx) => (
            <div key={wIdx} role="row" className="flex flex-col gap-[2px]">
              {week.map((cell) => {
                const isHovered = hoveredCell?.dateIso === cell.dateIso;
                return (
                  <div
                    key={cell.dateIso}
                    role="gridcell"
                    aria-label={`${cell.count} contributions on ${cell.dateLabel}`}
                    onMouseEnter={() => setHoveredCell(cell)}
                    onClick={() => setHoveredCell(cell)}
                    style={{
                      backgroundColor: cell.inYear
                        ? GITHUB_LEVEL_COLORS[cell.level]
                        : 'rgba(255, 255, 255, 0.025)',
                    }}
                    className={`h-[6px] w-[6px] cursor-pointer rounded-[1.5px] ${
                      isHovered ? 'ring-1 ring-white/90' : ''
                    }`}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {/* Footer hairline: inspected day readout + Less/More intensity legend */}
      <div className="mt-2 flex h-[22px] items-center justify-between border-t border-white/10 pt-1.5">
        <span className="min-w-0 truncate text-[9.5px] leading-none font-medium text-zinc-300 tabular-nums">
          {hoveredCell
            ? `${hoveredCell.count} ${hoveredCell.count === 1 ? 'contribution' : 'contributions'} on ${hoveredCell.dateLabel}, ${snap.year}`
            : `Jan – Dec ${snap.year} · ${snap.activeDaysCount} active days · ${snap.currentStreak}d streak`}
        </span>

        <div className="flex shrink-0 items-center gap-1.5 text-[9px] leading-none text-zinc-400">
          <span>Less</span>
          <div className="flex items-center gap-[2.5px]" aria-hidden="true">
            {GITHUB_LEVEL_COLORS.map((color, lvl) => (
              <span
                key={lvl}
                style={{ backgroundColor: color }}
                className="h-[6px] w-[6px] rounded-[1.5px]"
              />
            ))}
          </div>
          <span>More</span>
        </div>
      </div>
    </aside>
  );
}
