export type DesktopAppId =
  | 'pockettrades'
  | 'studentflow'
  | 'chemquest'
  | 'auvrynt'
  | 'typeduel'
  | 'tsukiai';

export interface DesktopAppMeta {
  id: DesktopAppId;
  name: string;
  shortLabel: string;
  url: string;
  repo: string;
  category: 'Web App' | 'Playable Demo' | 'Plugin' | 'AI Assistant';
  accent: string;
  iconBg: string;
  iconGlyph: string;
  iconSrc: string;
}

export const DESKTOP_APPS: DesktopAppMeta[] = [
  {
    id: 'pockettrades',
    name: 'Pocket Trades',
    shortLabel: 'Pocket Trades',
    url: 'https://pocket-trade-eight.vercel.app',
    repo: 'EN-rain/PocketTrade',
    category: 'Web App',
    accent: '#0B6B61',
    iconBg: '#0B6B61',
    iconGlyph: 'PT',
    iconSrc: '/assets/app-icons/pockettrades.png',
  },
  {
    id: 'studentflow',
    name: 'StudentFlow',
    shortLabel: 'StudentFlow',
    url: 'https://studentflow-web-nu.vercel.app',
    repo: 'EN-rain/StudentFLow',
    category: 'Web App',
    accent: '#0f766e',
    iconBg: '#042f2e',
    iconGlyph: 'SF',
    iconSrc: '/assets/app-icons/studentflow.svg',
  },
  {
    id: 'chemquest',
    name: 'ChemQuest',
    shortLabel: 'ChemQuest',
    url: 'app://chemquest',
    repo: 'EN-rain/ChemQuest',
    category: 'Playable Demo',
    accent: '#f59e0b',
    iconBg: '#000000',
    iconGlyph: 'CQ',
    iconSrc: '/assets/app-icons/chemquest.webp',
  },
  {
    id: 'auvrynt',
    name: 'Auvrynt',
    shortLabel: 'Auvrynt',
    url: 'plugin://auvrynt-mcp',
    repo: 'EN-rain/Auvrynt',
    category: 'Plugin',
    accent: '#c084fc',
    iconBg: '#11051f',
    iconGlyph: 'AV',
    iconSrc: '/assets/app-icons/auvrynt.webp',
  },
  {
    id: 'typeduel',
    name: 'TypeDuel',
    shortLabel: 'TypeDuel',
    url: 'game://typeduel.arena',
    repo: 'EN-rain/TypeDuel',
    category: 'Playable Demo',
    accent: '#dc2626',
    iconBg: '#0e1624',
    iconGlyph: 'TD',
    iconSrc: '/assets/app-icons/typeduel.webp',
  },
  {
    id: 'tsukiai',
    name: 'Tsuki AI',
    shortLabel: 'Tsuki AI',
    url: 'http://localhost:5173',
    repo: 'EN-rain/TsukiAI-Desktop',
    category: 'AI Assistant',
    accent: '#e8c07a',
    iconBg: '#0b1020',
    iconGlyph: '月',
    iconSrc: '/assets/app-icons/tsukiai.webp',
  },
];

export function isLandscapeGameApp(appId: DesktopAppId | null): boolean {
  return appId === 'chemquest' || appId === 'typeduel';
}
