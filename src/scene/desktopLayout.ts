import type { DesktopAppId } from '../components/desktop/types';
import type { DesktopIconPos, DesktopSyncedState } from '../types/scene';

export const MONITOR_VIRTUAL_W = 1024;
export const MONITOR_VIRTUAL_H = 620;
export const MONITOR_TASKBAR_H = 44;
export const DESKTOP_WORKAREA_H = MONITOR_VIRTUAL_H - MONITOR_TASKBAR_H;

export const DESKTOP_FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
export const DESKTOP_WALLPAPER_URL = '/assets/desktop-wallpaper.webp?v=4';
export const MONITOR_BOOT_DURATION_MS = 2300;

export const DEFAULT_ICON_POSITIONS: Record<DesktopAppId, DesktopIconPos> = {
  pockettrades: { x: 24, y: 24 },
  studentflow: { x: 140, y: 24 },
  chemquest: { x: 24, y: 136 },
  auvrynt: { x: 140, y: 136 },
  typeduel: { x: 24, y: 248 },
  tsukiai: { x: 140, y: 248 },
};

export const DEFAULT_WIN_POS = { x: 84, y: 16 };
export const DEFAULT_WIN_SIZE = { w: 916, h: 544 };

export const MUSIC_WIDGET_RECT = {
  x: MONITOR_VIRTUAL_W - 248 - 24,
  y: 20,
  w: 248,
  h: 184,
} as const;

export const GITHUB_WIDGET_RECT = {
  x: 24,
  y: DESKTOP_WORKAREA_H - 148 - 18,
  w: 474,
  h: 148,
} as const;

export function createInitialDesktopSyncedState(): DesktopSyncedState {
  return {
    activeAppId: null,
    openApps: [],
    minimized: false,
    maximized: false,
    winPos: { ...DEFAULT_WIN_POS },
    iconPositions: { ...DEFAULT_ICON_POSITIONS },
  };
}

export function clampIconPosition(x: number, y: number): DesktopIconPos {
  return {
    x: Math.max(8, Math.min(MONITOR_VIRTUAL_W - 112, Math.round(x))),
    y: Math.max(8, Math.min(DESKTOP_WORKAREA_H - 102, Math.round(y))),
  };
}

export function clampWindowPosition(x: number, y: number): { x: number; y: number } {
  return {
    x: Math.max(-DEFAULT_WIN_SIZE.w + 180, Math.min(MONITOR_VIRTUAL_W - 180, Math.round(x))),
    y: Math.max(0, Math.min(DESKTOP_WORKAREA_H - 36, Math.round(y))),
  };
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = [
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

export function formatDesktopClock(now: Date): string {
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${DAYS[now.getDay()]} ${MONTHS[now.getMonth()]} ${now.getDate()} ${hh}:${mm}`;
}
