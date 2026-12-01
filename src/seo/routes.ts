import { APP_HOME_CONTENT } from '../components/desktop/appHomeData';
import { DESKTOP_APPS, type DesktopAppId } from '../components/desktop/types';

export const SITE_ORIGIN = 'https://en-rain.tech';
export const SITE_NAME = 'Edrian Nieves — 3D WebGL Portfolio';
export const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/og-preview.jpg`;
export const DEFAULT_OG_IMAGE_WIDTH = 1200;
export const DEFAULT_OG_IMAGE_HEIGHT = 630;
export const DEFAULT_OG_IMAGE_TYPE = 'image/jpeg';

export interface SeoRouteMeta {
  path: string;
  canonicalUrl: string;
  title: string;
  description: string;
  ogType: 'website' | 'article';
  ogImage: string;
  ogImageType: string;
  ogImageWidth: number;
  ogImageHeight: number;
  ogImageAlt: string;
  twitterCard: 'summary_large_image';
  appId?: DesktopAppId;
  jsonLd: Record<string, unknown>;
  noscriptHtml: string;
}

const PERSON_NODE = {
  '@type': 'Person',
  '@id': `${SITE_ORIGIN}/#person`,
  name: 'Edrian C. Nieves',
  alternateName: 'EN-rain',
  url: `${SITE_ORIGIN}/`,
  jobTitle: 'Creative Full-Stack & 3D WebGL Developer',
  description:
    'BSIT graduate (High Distinction) and creative full-stack developer building interactive 3D WebGL websites, Three.js experiences, web apps, and mobile applications.',
  email: 'mailto:nieves.edriancit2011@gmail.com',
  knowsAbout: [
    'Three.js',
    'WebGL',
    'WebGL2',
    'GLSL Shaders',
    'Interactive 3D Websites',
    'React',
    'TypeScript',
    'Full-Stack Development',
    'UI/UX Engineering',
    'Godot',
    'Node.js',
  ],
  sameAs: [
    'https://github.com/EN-rain',
    'https://www.linkedin.com/in/en-rain/',
    'https://www.facebook.com/en.rain403',
  ],
  address: {
    '@type': 'PostalAddress',
    addressLocality: 'Leon, Iloilo',
    addressCountry: 'PH',
  },
} as const;

const WEBSITE_NODE = {
  '@type': 'WebSite',
  '@id': `${SITE_ORIGIN}/#website`,
  url: `${SITE_ORIGIN}/`,
  name: 'Edrian Nieves – Interactive 3D WebGL & Three.js Portfolio',
  alternateName: ['EN-rain 3D Portfolio', "Mita's Bedroom — Three.js"],
  description:
    'Interactive 3D WebGL & Three.js developer portfolio by Edrian C. Nieves featuring baked lighting, cel-shaded outlines, a rigged hardcover book, playable desktop monitor OS, real-time planar mirrors, and first-person explore mode.',
  inLanguage: 'en-US',
  publisher: { '@id': `${SITE_ORIGIN}/#person` },
} as const;

export function getProjectRoutePath(appId: DesktopAppId): string {
  return `/works/${appId}`;
}

export function parseProjectIdFromPath(pathname: string): DesktopAppId | null {
  const normalized = pathname.replace(/\/+$/, '').toLowerCase();
  const match = normalized.match(/^\/works\/([a-z0-9-]+)$/);
  if (!match) return null;
  const candidate = match[1];
  const found = DESKTOP_APPS.find((app) => app.id === candidate);
  return found ? found.id : null;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildProjectLinksNav(activeAppId?: DesktopAppId): string {
  const items = DESKTOP_APPS.map((app) => {
    const content = APP_HOME_CONTENT[app.id];
    const href = getProjectRoutePath(app.id);
    const currentAttr = app.id === activeAppId ? ' aria-current="page"' : '';
    return `        <li><a href="${href}"${currentAttr}>${escapeHtml(app.name)}</a> — ${escapeHtml(content.subtitle)}</li>`;
  }).join('\n');

  return `      <nav aria-label="Portfolio navigation">
        <p><a href="/">3D Bedroom Home</a> · <a href="/about">About Diary</a> · <a href="/works">Works &amp; Playable Desktop</a></p>
        <ul>
${items}
        </ul>
      </nav>`;
}

const PROJECT_SEO_CONFIG: Record<
  DesktopAppId,
  {
    title: string;
    description: string;
    ogImageAlt: string;
    schemaType: 'SoftwareApplication' | 'VideoGame';
    applicationCategory?: string;
    genre?: string;
    operatingSystem: string;
    liveUrl?: string;
  }
> = {
  pockettrades: {
    title: 'Pocket Trades – Used-Phone Marketplace | Edrian Nieves',
    description:
      'Explore Pocket Trades, a full-stack used-phone marketplace built with Flutter, NestJS, Prisma, PostgreSQL, Socket.IO chat, and a React moderation dashboard.',
    ogImageAlt:
      'Pocket Trades full-stack used-phone marketplace showcase inside Edrian Nieves 3D portfolio',
    schemaType: 'SoftwareApplication',
    applicationCategory: 'ShoppingApplication',
    operatingSystem: 'Web, Android',
    liveUrl: 'https://pocket-trade-eight.vercel.app',
  },
  studentflow: {
    title: 'StudentFlow – School Management Portal | Edrian Nieves',
    description:
      'Try StudentFlow, a role-based school management platform with Laravel 12, Sanctum API, online exams, attendance tracking, PDF reports, and an Android app.',
    ogImageAlt:
      'StudentFlow school management portal and Android companion app by Edrian Nieves',
    schemaType: 'SoftwareApplication',
    applicationCategory: 'EducationalApplication',
    operatingSystem: 'Web, Android',
    liveUrl: 'https://studentflow-web-nu.vercel.app',
  },
  chemquest: {
    title: 'ChemQuest – Chemistry Learning RPG | Edrian Nieves',
    description:
      'Play ChemQuest directly in the browser—a Godot 4.6 chemistry learning RPG featuring a pixel hometown hub, quests, element glossary, and interactive minigames.',
    ogImageAlt:
      'ChemQuest interactive chemistry learning RPG playable inside Edrian Nieves 3D portfolio',
    schemaType: 'VideoGame',
    genre: 'Educational RPG & Puzzle Game',
    operatingSystem: 'Web, Android',
  },
  auvrynt: {
    title: 'Auvrynt – Self-Hosted MCP Server & CLI | Edrian Nieves',
    description:
      'Discover Auvrynt, a Windows self-hosted Model Context Protocol (MCP) server and CLI with 150+ local workspace tools, live profile switching, and tunnel routing.',
    ogImageAlt:
      'Auvrynt self-hosted Model Context Protocol server and developer CLI by Edrian Nieves',
    schemaType: 'SoftwareApplication',
    applicationCategory: 'DeveloperApplication',
    operatingSystem: 'Windows, Node.js',
  },
  typeduel: {
    title: 'TypeDuel – Pixel Typing Arena Game | Edrian Nieves',
    description:
      'Play TypeDuel, a 2D pixel-art competitive typing arena built with Godot 4.6, Node.js, and Socket.IO featuring fighters, active skills, and word disruptions.',
    ogImageAlt:
      'TypeDuel 2D pixel-art competitive typing arena game playable in Edrian Nieves 3D portfolio',
    schemaType: 'VideoGame',
    genre: 'Competitive Typing Arena Game',
    operatingSystem: 'Web, Desktop',
  },
  tsukiai: {
    title: 'Tsuki AI – Desktop Voice Assistant | Edrian Nieves',
    description:
      'Explore Tsuki AI, a .NET 8 and WPF real-time desktop voice assistant with multi-provider LLM routing, Qwen3-TTS synthesis, semantic memory, and Discord bridge.',
    ogImageAlt:
      'Tsuki AI .NET 8 and WPF desktop voice assistant with Discord voice bridge by Edrian Nieves',
    schemaType: 'SoftwareApplication',
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'Windows (.NET 8)',
  },
};

function buildProjectSeoRoute(appId: DesktopAppId): SeoRouteMeta {
  const app = DESKTOP_APPS.find((a) => a.id === appId)!;
  const content = APP_HOME_CONTENT[appId];
  const cfg = PROJECT_SEO_CONFIG[appId];
  const path = getProjectRoutePath(appId);
  const canonicalUrl = `${SITE_ORIGIN}${path}`;

  const projectNode: Record<string, unknown> = {
    '@type': cfg.schemaType,
    '@id': `${canonicalUrl}#project`,
    name: app.name,
    url: canonicalUrl,
    description: content.overview,
    operatingSystem: cfg.operatingSystem,
    image: DEFAULT_OG_IMAGE,
    keywords: content.stack.join(', '),
    author: { '@id': `${SITE_ORIGIN}/#person` },
    creator: { '@id': `${SITE_ORIGIN}/#person` },
    sameAs: cfg.liveUrl ? [content.repoUrl, cfg.liveUrl] : [content.repoUrl],
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD',
    },
  };

  if (cfg.schemaType === 'SoftwareApplication' && cfg.applicationCategory) {
    projectNode.applicationCategory = cfg.applicationCategory;
    projectNode.featureList = content.highlights.map((h) => `${h.title}: ${h.detail}`);
  } else if (cfg.schemaType === 'VideoGame' && cfg.genre) {
    projectNode.genre = cfg.genre;
    projectNode.playMode = appId === 'typeduel' ? 'MultiPlayer' : 'SinglePlayer';
  }

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      WEBSITE_NODE,
      {
        '@type': 'WebPage',
        '@id': `${canonicalUrl}#webpage`,
        url: canonicalUrl,
        name: cfg.title,
        description: cfg.description,
        isPartOf: { '@id': `${SITE_ORIGIN}/#website` },
        about: { '@id': `${canonicalUrl}#project` },
        primaryImageOfPage: {
          '@type': 'ImageObject',
          url: DEFAULT_OG_IMAGE,
          width: DEFAULT_OG_IMAGE_WIDTH,
          height: DEFAULT_OG_IMAGE_HEIGHT,
        },
        breadcrumb: { '@id': `${canonicalUrl}#breadcrumb` },
        inLanguage: 'en-US',
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${canonicalUrl}#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: 'Works', item: `${SITE_ORIGIN}/works` },
          { '@type': 'ListItem', position: 3, name: app.name, item: canonicalUrl },
        ],
      },
      projectNode,
      PERSON_NODE,
    ],
  };

  const highlightsHtml = content.highlights
    .map(
      (h) =>
        `        <li><strong>${escapeHtml(h.title)}:</strong> ${escapeHtml(h.detail)}</li>`,
    )
    .join('\n');

  const liveLinkHtml = cfg.liveUrl
    ? ` · <a href="${escapeHtml(cfg.liveUrl)}">Live Deployment</a>`
    : '';

  const noscriptHtml = `    <section style="max-width:720px;margin:48px auto;padding:24px;font-family:system-ui,sans-serif;color:#241421;">
      <h1>${escapeHtml(app.name)} — ${escapeHtml(content.subtitle)}</h1>
      <p><strong>${escapeHtml(content.headline)}</strong></p>
      <p>${escapeHtml(content.overview)}</p>
      <h2>Key Highlights</h2>
      <ul>
${highlightsHtml}
      </ul>
      <p><strong>Tech Stack:</strong> ${escapeHtml(content.stack.join(', '))}</p>
      <p>
        <a href="${escapeHtml(content.repoUrl)}">View Source on GitHub</a>${liveLinkHtml}
      </p>
      <h2>Explore More Projects by Edrian C. Nieves</h2>
${buildProjectLinksNav(appId)}
    </section>`;

  return {
    path,
    canonicalUrl,
    title: cfg.title,
    description: cfg.description,
    ogType: 'website',
    ogImage: DEFAULT_OG_IMAGE,
    ogImageType: DEFAULT_OG_IMAGE_TYPE,
    ogImageWidth: DEFAULT_OG_IMAGE_WIDTH,
    ogImageHeight: DEFAULT_OG_IMAGE_HEIGHT,
    ogImageAlt: cfg.ogImageAlt,
    twitterCard: 'summary_large_image',
    appId,
    jsonLd,
    noscriptHtml,
  };
}

const HOME_SEO_ROUTE: SeoRouteMeta = {
  path: '/',
  canonicalUrl: `${SITE_ORIGIN}/`,
  title: 'Edrian Nieves – Interactive 3D WebGL & Three.js Portfolio',
  description:
    "Explore Edrian Nieves's interactive 3D WebGL & Three.js portfolio featuring a rigged diary, playable desktop OS, real-time mirrors, and explore mode.",
  ogType: 'website',
  ogImage: DEFAULT_OG_IMAGE,
  ogImageType: DEFAULT_OG_IMAGE_TYPE,
  ogImageWidth: DEFAULT_OG_IMAGE_WIDTH,
  ogImageHeight: DEFAULT_OG_IMAGE_HEIGHT,
  ogImageAlt:
    'Interactive 3D WebGL anime bedroom portfolio built with Three.js and React by Edrian C. Nieves',
  twitterCard: 'summary_large_image',
  jsonLd: {
    '@context': 'https://schema.org',
    '@graph': [
      WEBSITE_NODE,
      {
        '@type': 'WebPage',
        '@id': `${SITE_ORIGIN}/#webpage`,
        url: `${SITE_ORIGIN}/`,
        name: 'Edrian Nieves – Interactive 3D WebGL & Three.js Portfolio',
        isPartOf: { '@id': `${SITE_ORIGIN}/#website` },
        about: { '@id': `${SITE_ORIGIN}/#person` },
        primaryImageOfPage: {
          '@type': 'ImageObject',
          url: DEFAULT_OG_IMAGE,
          width: DEFAULT_OG_IMAGE_WIDTH,
          height: DEFAULT_OG_IMAGE_HEIGHT,
        },
        breadcrumb: { '@id': `${SITE_ORIGIN}/#breadcrumb` },
        inLanguage: 'en-US',
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${SITE_ORIGIN}/#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: 'About', item: `${SITE_ORIGIN}/about` },
          { '@type': 'ListItem', position: 3, name: 'Works', item: `${SITE_ORIGIN}/works` },
        ],
      },
      {
        '@type': 'WebApplication',
        '@id': `${SITE_ORIGIN}/#webapp`,
        name: 'Edrian Nieves – Interactive 3D WebGL & Three.js Portfolio',
        url: `${SITE_ORIGIN}/`,
        applicationCategory: 'DesignApplication',
        operatingSystem: 'All',
        browserRequirements: 'Requires WebGL or WebGL2',
        inLanguage: 'en-US',
        isAccessibleForFree: true,
        image: DEFAULT_OG_IMAGE,
        screenshot: DEFAULT_OG_IMAGE,
        description:
          'Explore an interactive 3D WebGL bedroom built with React and Three.js featuring anime cel-shading, a rigged 4-page About diary, a working virtual desktop monitor with playable apps, real-time planar mirrors, spatial audio, and first-person exploration.',
        keywords:
          '3D portfolio, WebGL, WebGL2, Three.js, React, TypeScript, interactive 3D website, creative developer portfolio, full-stack developer, Edrian Nieves, EN-rain',
        featureList: [
          'Real-time WebGL and Three.js interactive 3D bedroom environment',
          'Anime cel-shading, custom ink outlines, and baked global illumination',
          'Rigged 4-page 3D hardcover About diary with certificates',
          'Playable virtual desktop monitor OS showcasing live apps and games',
          'Interactive 3D smartphone contacts rig and letterbox',
          'Real-time planar mirror reflections, spatial audio, and first-person explore mode',
        ],
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'USD',
        },
        author: { '@id': `${SITE_ORIGIN}/#person` },
        creator: { '@id': `${SITE_ORIGIN}/#person` },
      },
      PERSON_NODE,
      {
        '@type': 'ItemList',
        '@id': `${SITE_ORIGIN}/#projects`,
        name: 'Featured Projects by Edrian C. Nieves',
        itemListElement: DESKTOP_APPS.map((app, index) => {
          const cfg = PROJECT_SEO_CONFIG[app.id];
          const item: Record<string, unknown> = {
            '@type': cfg.schemaType,
            name: app.name,
            url: `${SITE_ORIGIN}${getProjectRoutePath(app.id)}`,
          };
          if (cfg.applicationCategory) item.applicationCategory = cfg.applicationCategory;
          if (cfg.genre) item.genre = cfg.genre;
          return {
            '@type': 'ListItem',
            position: index + 1,
            item,
          };
        }),
      },
    ],
  },
  noscriptHtml: `    <section style="max-width:720px;margin:48px auto;padding:24px;font-family:system-ui,sans-serif;color:#241421;">
      <h1>Edrian C. Nieves — Interactive 3D WebGL &amp; Three.js Developer Portfolio</h1>
      <p>
        Enable JavaScript and WebGL to explore this interactive 3D bedroom portfolio built with React, TypeScript,
        and Three.js—featuring anime cel-shading, custom WebGL2 shaders, a rigged 4-page About diary,
        real-time planar mirrors, first-person exploration, and a playable desktop monitor OS.
      </p>
      <h2>Featured Projects</h2>
${buildProjectLinksNav()}
      <p>
        Connect on <a href="https://github.com/EN-rain">GitHub</a> or
        <a href="https://www.linkedin.com/in/en-rain/">LinkedIn</a>.
      </p>
    </section>`,
};

const ABOUT_SEO_ROUTE: SeoRouteMeta = {
  path: '/about',
  canonicalUrl: `${SITE_ORIGIN}/about`,
  title: 'About Edrian Nieves – 3D Diary, Skills & Certificates',
  description:
    "Read Edrian C. Nieves's interactive 3D hardcover diary covering his BSIT background, full-stack & WebGL engineering experience, and verified certificates.",
  ogType: 'website',
  ogImage: DEFAULT_OG_IMAGE,
  ogImageType: DEFAULT_OG_IMAGE_TYPE,
  ogImageWidth: DEFAULT_OG_IMAGE_WIDTH,
  ogImageHeight: DEFAULT_OG_IMAGE_HEIGHT,
  ogImageAlt:
    'Rigged 3D hardcover About diary inside Edrian C. Nieves Three.js developer portfolio',
  twitterCard: 'summary_large_image',
  jsonLd: {
    '@context': 'https://schema.org',
    '@graph': [
      WEBSITE_NODE,
      {
        '@type': 'ProfilePage',
        '@id': `${SITE_ORIGIN}/about#webpage`,
        url: `${SITE_ORIGIN}/about`,
        name: 'About Edrian Nieves – 3D Diary, Skills & Certificates',
        description:
          "Read Edrian C. Nieves's interactive 3D hardcover diary covering his BSIT background, full-stack & WebGL engineering experience, and verified certificates.",
        isPartOf: { '@id': `${SITE_ORIGIN}/#website` },
        mainEntity: { '@id': `${SITE_ORIGIN}/#person` },
        primaryImageOfPage: {
          '@type': 'ImageObject',
          url: DEFAULT_OG_IMAGE,
          width: DEFAULT_OG_IMAGE_WIDTH,
          height: DEFAULT_OG_IMAGE_HEIGHT,
        },
        breadcrumb: { '@id': `${SITE_ORIGIN}/about#breadcrumb` },
        inLanguage: 'en-US',
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${SITE_ORIGIN}/about#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: 'About', item: `${SITE_ORIGIN}/about` },
        ],
      },
      PERSON_NODE,
    ],
  },
  noscriptHtml: `    <section style="max-width:720px;margin:48px auto;padding:24px;font-family:system-ui,sans-serif;color:#241421;">
      <h1>About Edrian C. Nieves (EN-rain)</h1>
      <p>
        BSIT graduate (High Distinction) and creative full-stack &amp; 3D WebGL developer from Iloilo, Philippines.
        Experienced in React, TypeScript, Three.js, WebGL2, Node.js, NestJS, Laravel, Flutter, .NET 8, and Godot.
      </p>
      <p>
        Enable JavaScript and WebGL to flip through the rigged 4-page 3D hardcover diary, inspect verified certificates,
        or download the <a href="/assets/Edrian-Nieves-Resume.pdf">PDF Resume</a>.
      </p>
      <h2>Featured Projects</h2>
${buildProjectLinksNav()}
    </section>`,
};

const WORKS_SEO_ROUTE: SeoRouteMeta = {
  path: '/works',
  canonicalUrl: `${SITE_ORIGIN}/works`,
  title: 'Works & Playable Desktop – Projects by Edrian Nieves',
  description:
    'Try live demos and explore six featured apps and games by Edrian Nieves inside a playable 3D virtual desktop: Pocket Trades, StudentFlow, ChemQuest, and more.',
  ogType: 'website',
  ogImage: DEFAULT_OG_IMAGE,
  ogImageType: DEFAULT_OG_IMAGE_TYPE,
  ogImageWidth: DEFAULT_OG_IMAGE_WIDTH,
  ogImageHeight: DEFAULT_OG_IMAGE_HEIGHT,
  ogImageAlt:
    'Playable 3D virtual desktop monitor showcasing featured apps and games by Edrian C. Nieves',
  twitterCard: 'summary_large_image',
  jsonLd: {
    '@context': 'https://schema.org',
    '@graph': [
      WEBSITE_NODE,
      {
        '@type': 'CollectionPage',
        '@id': `${SITE_ORIGIN}/works#webpage`,
        url: `${SITE_ORIGIN}/works`,
        name: 'Works & Playable Desktop – Projects by Edrian Nieves',
        description:
          'Try live demos and explore six featured apps and games by Edrian Nieves inside a playable 3D virtual desktop: Pocket Trades, StudentFlow, ChemQuest, and more.',
        isPartOf: { '@id': `${SITE_ORIGIN}/#website` },
        about: { '@id': `${SITE_ORIGIN}/#person` },
        primaryImageOfPage: {
          '@type': 'ImageObject',
          url: DEFAULT_OG_IMAGE,
          width: DEFAULT_OG_IMAGE_WIDTH,
          height: DEFAULT_OG_IMAGE_HEIGHT,
        },
        breadcrumb: { '@id': `${SITE_ORIGIN}/works#breadcrumb` },
        inLanguage: 'en-US',
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${SITE_ORIGIN}/works#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: 'Works', item: `${SITE_ORIGIN}/works` },
        ],
      },
      {
        '@type': 'ItemList',
        '@id': `${SITE_ORIGIN}/works#projects`,
        name: 'Featured Projects by Edrian C. Nieves',
        itemListElement: DESKTOP_APPS.map((app, index) => {
          const cfg = PROJECT_SEO_CONFIG[app.id];
          const item: Record<string, unknown> = {
            '@type': cfg.schemaType,
            name: app.name,
            url: `${SITE_ORIGIN}${getProjectRoutePath(app.id)}`,
          };
          if (cfg.applicationCategory) item.applicationCategory = cfg.applicationCategory;
          if (cfg.genre) item.genre = cfg.genre;
          return {
            '@type': 'ListItem',
            position: index + 1,
            item,
          };
        }),
      },
      PERSON_NODE,
    ],
  },
  noscriptHtml: `    <section style="max-width:720px;margin:48px auto;padding:24px;font-family:system-ui,sans-serif;color:#241421;">
      <h1>Works &amp; Playable Desktop — Featured Projects by Edrian C. Nieves</h1>
      <p>
        Explore full-stack web apps, playable Godot games, developer tools, and desktop AI projects built by Edrian C. Nieves.
      </p>
${buildProjectLinksNav()}
    </section>`,
};

export const PROJECT_SEO_ROUTES: SeoRouteMeta[] = DESKTOP_APPS.map((app) =>
  buildProjectSeoRoute(app.id),
);

export const ALL_SEO_ROUTES: SeoRouteMeta[] = [
  HOME_SEO_ROUTE,
  ABOUT_SEO_ROUTE,
  WORKS_SEO_ROUTE,
  ...PROJECT_SEO_ROUTES,
];

const ROUTE_BY_PATH = new Map<string, SeoRouteMeta>(
  ALL_SEO_ROUTES.map((route) => [route.path, route]),
);

export function getSeoRouteByPath(pathname: string): SeoRouteMeta | undefined {
  const normalized = pathname === '/' ? '/' : pathname.replace(/\/+$/, '').toLowerCase();
  return ROUTE_BY_PATH.get(normalized);
}

export function getSeoRouteForState(options: {
  activeSection: 'about' | 'works' | null;
  activeDesktopApp: DesktopAppId | null;
}): SeoRouteMeta {
  if (options.activeSection === 'works') {
    if (options.activeDesktopApp) {
      return ROUTE_BY_PATH.get(getProjectRoutePath(options.activeDesktopApp)) ?? WORKS_SEO_ROUTE;
    }
    return WORKS_SEO_ROUTE;
  }
  if (options.activeSection === 'about') {
    return ABOUT_SEO_ROUTE;
  }
  return HOME_SEO_ROUTE;
}

function replaceMetaContent(
  html: string,
  attr: 'name' | 'property',
  key: string,
  value: string,
): string {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(
    `(<meta\\s+${attr}="${escapedKey}"\\s+content=")[^"]*("\\s*/?>)`,
    'i',
  );
  const safeVal = escapeHtml(value);
  return html.replace(re, `$1${safeVal}$2`);
}

export function applySeoToHtml(html: string, route: SeoRouteMeta): string {
  let out = html;

  out = out.replace(/<title>[^<]*<\/title>/i, `<title>${escapeHtml(route.title)}</title>`);
  out = out.replace(
    /(<link\s+rel="canonical"\s+href=")[^"]*("\s*\/?>)/i,
    `$1${escapeHtml(route.canonicalUrl)}$2`,
  );

  out = replaceMetaContent(out, 'name', 'description', route.description);

  // Open Graph tags
  out = replaceMetaContent(out, 'property', 'og:type', route.ogType);
  out = replaceMetaContent(out, 'property', 'og:url', route.canonicalUrl);
  out = replaceMetaContent(out, 'property', 'og:site_name', SITE_NAME);
  out = replaceMetaContent(out, 'property', 'og:title', route.title);
  out = replaceMetaContent(out, 'property', 'og:description', route.description);
  out = replaceMetaContent(out, 'property', 'og:image', route.ogImage);
  out = replaceMetaContent(out, 'property', 'og:image:secure_url', route.ogImage);
  out = replaceMetaContent(out, 'property', 'og:image:type', route.ogImageType);
  out = replaceMetaContent(out, 'property', 'og:image:width', String(route.ogImageWidth));
  out = replaceMetaContent(out, 'property', 'og:image:height', String(route.ogImageHeight));
  out = replaceMetaContent(out, 'property', 'og:image:alt', route.ogImageAlt);

  // Twitter / X Card tags
  out = replaceMetaContent(out, 'name', 'twitter:card', route.twitterCard);
  out = replaceMetaContent(out, 'name', 'twitter:url', route.canonicalUrl);
  out = replaceMetaContent(out, 'name', 'twitter:title', route.title);
  out = replaceMetaContent(out, 'name', 'twitter:description', route.description);
  out = replaceMetaContent(out, 'name', 'twitter:image', route.ogImage);
  out = replaceMetaContent(out, 'name', 'twitter:image:alt', route.ogImageAlt);

  // Structured data JSON-LD
  const serializedJsonLd = JSON.stringify(route.jsonLd, null, 2)
    .replace(/</g, '\\u003c')
    .split('\n')
    .map((line) => `    ${line}`)
    .join('\n');

  out = out.replace(
    /<!-- SEO:JSONLD:START -->[\s\S]*?<!-- SEO:JSONLD:END -->/,
    `<!-- SEO:JSONLD:START -->\n  <script type="application/ld+json">\n${serializedJsonLd}\n  </script>\n  <!-- SEO:JSONLD:END -->`,
  );

  // Semantic <noscript> fallback
  out = out.replace(
    /<!-- SEO:NOSCRIPT:START -->[\s\S]*?<!-- SEO:NOSCRIPT:END -->/,
    `<!-- SEO:NOSCRIPT:START -->\n  <noscript>\n${route.noscriptHtml}\n  </noscript>\n  <!-- SEO:NOSCRIPT:END -->`,
  );

  return out;
}
