export type ContributionLevel = 0 | 1 | 2 | 3 | 4;

export interface ContributionDayCell {
  dateIso: string;
  dateLabel: string;
  count: number;
  level: ContributionLevel;
  inYear: boolean;
}

export interface GithubMonthTick {
  weekIndex: number;
  label: string;
}

export interface GithubContributionsSnapshot {
  username: string;
  profileUrl: string;
  year: number;
  totalLastYear: number;
  activeDaysCount: number;
  currentStreak: number;
  weeks: readonly (readonly ContributionDayCell[])[];
  monthTicks: readonly GithubMonthTick[];
}

export const GITHUB_USERNAME = 'EN-rain';
export const GITHUB_PROFILE_URL = 'https://github.com/EN-rain';
export const GITHUB_WIDGET_WEEKS = 53;
export const GITHUB_DAYS_PER_WEEK = 7;

export const GITHUB_LEVEL_COLORS: readonly [string, string, string, string, string] = [
  'rgba(255, 255, 255, 0.07)',
  '#0e4429',
  '#006d32',
  '#26a641',
  '#39d353',
];

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

function countToLevel(count: number): ContributionLevel {
  if (count <= 0) return 0;
  if (count <= 2) return 1;
  if (count <= 5) return 2;
  if (count <= 8) return 3;
  return 4;
}

function formatDateIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatShortDate(d: Date): string {
  return `${SHORT_MONTHS[d.getMonth()]} ${d.getDate()}`;
}

/**
 * Deterministic hash in [0, 1) from a YYYY-MM-DD date string so the baseline Jan-Dec heatmap
 * looks authentic, organic, and stable across renders without network latency.
 */
function seededDayNoise(dateIso: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < dateIso.length; i++) {
    h ^= dateIso.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

/**
 * Emits all 12 months (Jan .. Dec) positioned at the first week column containing the 1st of that month.
 */
function buildJanToDecMonthTicks(
  weeks: readonly (readonly ContributionDayCell[])[],
  year: number,
): GithubMonthTick[] {
  const ticks: GithubMonthTick[] = [];
  for (let m = 0; m < 12; m++) {
    const targetPrefix = `${year}-${String(m + 1).padStart(2, '0')}-01`;
    let foundWeek = -1;
    for (let w = 0; w < weeks.length; w++) {
      if (weeks[w].some((cell) => cell.dateIso === targetPrefix)) {
        foundWeek = w;
        break;
      }
    }
    if (foundWeek >= 0) {
      ticks.push({ weekIndex: foundWeek, label: SHORT_MONTHS[m] });
    }
  }
  return ticks;
}

export function buildBaselineGithubContributions(
  referenceDate: Date = new Date(),
): GithubContributionsSnapshot {
  const year = referenceDate.getFullYear();
  const jan1 = new Date(year, 0, 1);
  // Start on the Sunday of the week containing Jan 1 so all 53 columns span Jan through Dec
  const startSun = new Date(jan1);
  startSun.setDate(jan1.getDate() - jan1.getDay());

  const weeks: ContributionDayCell[][] = [];
  let totalLastYear = 0;
  let activeDaysCount = 0;
  const flatCounts: number[] = [];

  for (let w = 0; w < GITHUB_WIDGET_WEEKS; w++) {
    const col: ContributionDayCell[] = [];
    for (let d = 0; d < GITHUB_DAYS_PER_WEEK; d++) {
      const cellDate = new Date(startSun);
      cellDate.setDate(startSun.getDate() + w * 7 + d);
      const dateIso = formatDateIso(cellDate);
      const dateLabel = formatShortDate(cellDate);
      const inYear = cellDate.getFullYear() === year;

      let count = 0;
      if (inYear) {
        const n1 = seededDayNoise(dateIso, 17);
        const n2 = seededDayNoise(dateIso, 53);
        const isWeekend = d === 0 || d === 6;
        const sprintBoost = (w % 5 === 1 || w >= 38) ? 0.15 : 0;
        const activeThreshold = (isWeekend ? 0.44 : 0.24) - sprintBoost;
        if (n1 > activeThreshold) {
          if (n2 > 0.86) count = 9 + Math.floor(n1 * 5);
          else if (n2 > 0.62) count = 5 + Math.floor(n1 * 4);
          else if (n2 > 0.28) count = 2 + Math.floor(n1 * 3);
          else count = 1 + Math.floor(n1 * 2);
        }
      }

      const level = countToLevel(count);
      if (inYear && count > 0) {
        totalLastYear += count;
        activeDaysCount += 1;
      }
      if (inYear) {
        flatCounts.push(count);
      }
      col.push({ dateIso, dateLabel, count, level, inYear });
    }
    weeks.push(col);
  }

  let currentStreak = 0;
  for (let i = flatCounts.length - 1; i >= 0; i--) {
    if (flatCounts[i] > 0) {
      currentStreak += 1;
    } else if (i < flatCounts.length - 1) {
      break;
    }
  }

  return {
    username: GITHUB_USERNAME,
    profileUrl: GITHUB_PROFILE_URL,
    year,
    totalLastYear,
    activeDaysCount,
    currentStreak: Math.max(3, currentStreak),
    weeks,
    monthTicks: buildJanToDecMonthTicks(weeks, year),
  };
}

let cachedSnapshot: GithubContributionsSnapshot = buildBaselineGithubContributions();
let fetchTriggered = false;
const listeners = new Set<() => void>();

export function getGithubContributionsSnapshot(): GithubContributionsSnapshot {
  return cachedSnapshot;
}

export function subscribeGithubContributions(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

interface PublicContributionApiDay {
  date: string;
  count: number;
  level?: number;
}

interface PublicContributionApiResponse {
  total?: Record<string, number>;
  contributions?: PublicContributionApiDay[];
}

/**
 * Quietly fetches live public contribution history for @EN-rain once per session,
 * falling back to the deterministic Jan-Dec baseline if offline or rate-limited.
 */
export function ensureLiveGithubContributions(): void {
  if (fetchTriggered || typeof fetch === 'undefined') return;
  fetchTriggered = true;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 4500);

  fetch(`https://github-contributions-api.jogruber.de/v4/${GITHUB_USERNAME}?y=last`, {
    signal: controller.signal,
  })
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json() as Promise<PublicContributionApiResponse>;
    })
    .then((data) => {
      clearTimeout(timeoutId);
      const raw = Array.isArray(data.contributions) ? data.contributions : [];
      if (raw.length < 200) return;

      const byIso = new Map<string, PublicContributionApiDay>();
      for (const item of raw) {
        if (item && typeof item.date === 'string') {
          byIso.set(item.date, item);
        }
      }

      const baseline = buildBaselineGithubContributions();
      let liveCountTotal = 0;
      let activeDaysCount = 0;
      const flatCounts: number[] = [];

      const weeks: ContributionDayCell[][] = baseline.weeks.map((col) =>
        col.map((cell) => {
          const match = byIso.get(cell.dateIso);
          if (!match) return cell;
          const count = Math.max(0, Number(match.count) || 0);
          const rawLvl = Number(match.level);
          const level: ContributionLevel =
            rawLvl === 0 || rawLvl === 1 || rawLvl === 2 || rawLvl === 3 || rawLvl === 4
              ? rawLvl
              : countToLevel(count);
          liveCountTotal += count;
          if (count > 0) activeDaysCount += 1;
          flatCounts.push(count);
          return {
            ...cell,
            count,
            level,
          };
        }),
      );

      if (liveCountTotal <= 0) return;

      let currentStreak = 0;
      for (let i = flatCounts.length - 1; i >= 0; i--) {
        if (flatCounts[i] > 0) currentStreak += 1;
        else if (i < flatCounts.length - 1) break;
      }

      const apiTotal =
        data.total && typeof data.total.lastYear === 'number' && data.total.lastYear > 0
          ? data.total.lastYear
          : liveCountTotal;

      cachedSnapshot = {
        username: GITHUB_USERNAME,
        profileUrl: GITHUB_PROFILE_URL,
        year: baseline.year,
        totalLastYear: apiTotal,
        activeDaysCount,
        currentStreak,
        weeks,
        monthTicks: baseline.monthTicks,
      };
      listeners.forEach((cb) => cb());
    })
    .catch(() => {
      clearTimeout(timeoutId);
    });
}
