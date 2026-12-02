import { DESKTOP_APPS, type DesktopAppId } from './types';

export type DesktopAppViewMode = 'home' | 'demo';

export interface AppHighlightItem {
  title: string;
  detail: string;
}

export interface AppHomeContent {
  id: DesktopAppId;
  repoUrl: string;
  subtitle: string;
  headline: string;
  overview: string;
  hasDemo: boolean;
  ctaLabel: string;
  highlights: AppHighlightItem[];
  stack: string[];
  previewImage?: {
    src: string;
    alt: string;
    pixelated?: boolean;
  };
}

export const APP_HOME_CONTENT: Record<DesktopAppId, AppHomeContent> = {
  pockettrades: {
    id: 'pockettrades',
    repoUrl: 'https://github.com/EN-rain/PocketTrade',
    subtitle: 'Used-phone marketplace',
    headline: 'Buy and sell pre-owned phones with confidence.',
    overview:
      'PocketTrade is a full-stack marketplace built for trading second-hand smartphones across a Flutter Android app, a NestJS API, and a React moderation dashboard.',
    hasDemo: true,
    ctaLabel: 'Demo',
    highlights: [
      {
        title: 'Verified accounts',
        detail: 'Email sign-in with Mailjet OTP verification, password resets, and rotating JWT sessions.',
      },
      {
        title: 'Live buyer-seller chat',
        detail: 'Browse by model, storage, and battery health, save favorites, and message in real time over Socket.IO.',
      },
      {
        title: 'Safety and moderation',
        detail: 'Built-in listing management, user blocking, abuse reporting, and a React admin panel with charts.',
      },
    ],
    stack: ['NestJS', 'TypeScript', 'Prisma', 'PostgreSQL', 'Socket.IO', 'Cloudinary', 'React', 'Flutter'],
  },
  studentflow: {
    id: 'studentflow',
    repoUrl: 'https://github.com/EN-rain/StudentFLow',
    subtitle: 'School management platform',
    headline: 'Classes, attendance, grades, and exams in one place.',
    overview:
      'StudentFlow connects administrators, teachers, and students across a Laravel 12 web portal, a Sanctum API, and a native Java Android companion app.',
    hasDemo: true,
    ctaLabel: 'Demo',
    highlights: [
      {
        title: 'Role-based school portals',
        detail: 'Dedicated workflows for admins, teachers, and students with class rosters, join requests, and attendance.',
      },
      {
        title: 'Grades and online exams',
        detail: 'Manage weighted grade categories, assignments, timed exams with magic links, and class announcements.',
      },
      {
        title: 'OAuth login and PDF reports',
        detail: 'Supports Google and GitHub student sign-in alongside printable Dompdf academic reports and logs.',
      },
    ],
    stack: ['PHP 8.2', 'Laravel 12', 'Sanctum', 'Blade', 'SQLite', 'Dompdf', 'Java 17', 'Android'],
  },
  chemquest: {
    id: 'chemquest',
    repoUrl: 'https://github.com/EN-rain/ChemQuest',
    subtitle: 'Chemistry learning RPG',
    headline: 'Explore Hometown and learn chemistry by playing.',
    overview:
      'ChemQuest is a story-driven Godot 4.6 game that blends a top-down town hub, quests from Uncle Wiz, an element glossary, and interactive chemistry minigames.',
    hasDemo: true,
    ctaLabel: 'Demo',
    highlights: [
      {
        title: 'Story-driven hometown hub',
        detail: 'Talk to NPCs, follow quests, and pick up right where you left off with automatic save states.',
      },
      {
        title: 'Hands-on chemistry lessons',
        detail: 'Play minigames covering elements, compounds, mixtures, density, accuracy vs. precision, and states of matter.',
      },
      {
        title: 'Glossary and achievements',
        detail: 'Unlock rewards as you complete chapters, check element facts anytime, and play on Android or Web.',
      },
    ],
    stack: ['Godot 4.6', 'GDScript', 'Pixel Art', 'Android', 'Web'],
    previewImage: {
      src: '/assets/chemquest/chapter1.webp',
      alt: 'ChemQuest Chapter 1 Hometown scene',
      pixelated: true,
    },
  },
  auvrynt: {
    id: 'auvrynt',
    repoUrl: 'https://github.com/EN-rain/Auvrynt',
    subtitle: 'Self-hosted MCP plugin',
    headline: 'Give web AI assistants secure, real-time access to your local workspace.',
    overview:
      'Auvrynt is a Windows self-hosted Model Context Protocol (MCP) server and CLI distributed on npm that connects clients like ChatGPT, Claude, and Kimi to your local files, terminals, and creative tools over a managed Cloudflare or ngrok tunnel.',
    hasDemo: false,
    ctaLabel: 'View on GitHub',
    highlights: [
      {
        title: '150+ local workspace tools',
        detail: 'Read and edit source files, run builds and tests, manage Git worktrees, tail processes, and capture Playwright screenshots.',
      },
      {
        title: 'Live profile switching',
        detail: 'Toggle Web, .NET, Godot (C# and GDScript), Blender, Aseprite, and Serena integrations live without restarting the server or tunnel.',
      },
      {
        title: 'Local-first security & routing',
        detail: 'Keep all code on your machine behind local owner-token approval, isolated project roots, and automatic project-type routing.',
      },
    ],
    stack: ['Node.js', 'TypeScript', 'MCP SDK', 'Express 5', 'Drizzle ORM', 'SQLite', 'React'],
  },
  typeduel: {
    id: 'typeduel',
    repoUrl: 'https://github.com/EN-rain/TypeDuel',
    subtitle: 'Competitive pixel typing duel',
    headline: 'Turn typing speed and accuracy into round-based combat.',
    overview:
      'TypeDuel is a 2D pixel-art multiplayer typing arena built with Godot 4.6 and a Node.js server, where fighters spend mana on active skills and word disruptions to knock out their rival.',
    hasDemo: true,
    ctaLabel: 'Demo',
    highlights: [
      {
        title: 'Three distinct fighters',
        detail: 'Choose Riven, Liora, or Zephon and equip active skills like Quickslash, Whiplash, and Soulbreak.',
      },
      {
        title: 'Tactical typing rounds',
        detail: 'Race through synced prompts while passive disruptions like Reversal, Jumble, and Phantom pressure your opponent.',
      },
      {
        title: 'Multiplayer and rankings',
        detail: 'Queue into matchmaking or custom rooms with live Socket.IO sync, friends, chat, and leaderboards.',
      },
    ],
    stack: ['Godot 4.6', 'GDScript', 'Node.js', 'Express', 'Socket.IO', 'WebSocket', 'SQLite'],
    previewImage: {
      src: '/assets/typeduel/game-logo.webp',
      alt: 'TypeDuel emblem',
      pixelated: true,
    },
  },
  tsukiai: {
    id: 'tsukiai',
    repoUrl: 'https://github.com/EN-rain/TsukiAI-Desktop',
    subtitle: 'Desktop AI voice assistant',
    headline: 'Real-time voice chat with multi-provider routing and memory.',
    overview:
      'TsukiAI is a .NET 8 and WPF desktop voice assistant paired with a local HTTP API and a Node.js Discord voice bridge for conversational speech, memory recall, and custom voice synthesis.',
    hasDemo: false,
    ctaLabel: 'View on GitHub',
    highlights: [
      {
        title: 'Full voice pipeline',
        detail: 'Streams live speech recognition into Cerebras, Groq, Gemini, or Mistral and responds with Qwen3-TTS.',
      },
      {
        title: 'Persistent semantic memory',
        detail: 'Remembers context across conversations with separate desktop and Discord memory stores.',
      },
      {
        title: 'Discord voice sidecar',
        detail: 'Joins voice channels through a Node.js bridge with key rotation, retries, and synchronized text memory.',
      },
    ],
    stack: ['.NET 8', 'WPF', 'ASP.NET Core', 'Node.js', 'Qwen3-TTS', 'AssemblyAI', 'Supermemory'],
  },
};

export function createInitialAppViews(): Record<DesktopAppId, DesktopAppViewMode> {
  return {
    pockettrades: 'home',
    studentflow: 'home',
    chemquest: 'home',
    auvrynt: 'home',
    typeduel: 'home',
    tsukiai: 'home',
  };
}

export function getAppHomeContent(appId: DesktopAppId): AppHomeContent {
  return APP_HOME_CONTENT[appId];
}

export function hasCompleteAppHomeCatalog(): boolean {
  return DESKTOP_APPS.every((app) => {
    const entry = APP_HOME_CONTENT[app.id];
    return Boolean(entry && entry.repoUrl.startsWith('https://github.com/'));
  });
}
