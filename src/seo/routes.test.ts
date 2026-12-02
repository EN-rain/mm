import { describe, expect, it } from 'vitest';
import { DESKTOP_APPS, type DesktopAppId } from '../components/desktop/types';
import {
  ALL_SEO_ROUTES,
  DEFAULT_OG_IMAGE,
  DEFAULT_OG_IMAGE_HEIGHT,
  DEFAULT_OG_IMAGE_TYPE,
  DEFAULT_OG_IMAGE_WIDTH,
  PROJECT_SEO_ROUTES,
  SITE_NAME,
  SITE_ORIGIN,
  applySeoToHtml,
  getProjectRoutePath,
  getSeoRouteByPath,
  getSeoRouteForState,
  parseProjectIdFromPath,
  type SeoRouteMeta,
} from './routes';

const SAMPLE_HTML_TEMPLATE = `<!doctype html>
<html lang="en">
<head>
  <title>Default Title</title>
  <meta name="description" content="Default description" />
  <link rel="canonical" href="https://en-rain.tech/" />
  <meta property="og:type" content="website" />
  <meta property="og:url" content="https://en-rain.tech/" />
  <meta property="og:site_name" content="Default Site" />
  <meta property="og:title" content="Default OG Title" />
  <meta property="og:description" content="Default OG Description" />
  <meta property="og:image" content="https://en-rain.tech/default.jpg" />
  <meta property="og:image:secure_url" content="https://en-rain.tech/default.jpg" />
  <meta property="og:image:type" content="image/jpeg" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="Default Alt" />
  <meta name="twitter:card" content="summary" />
  <meta name="twitter:url" content="https://en-rain.tech/" />
  <meta name="twitter:title" content="Default Twitter Title" />
  <meta name="twitter:description" content="Default Twitter Description" />
  <meta name="twitter:image" content="https://en-rain.tech/default.jpg" />
  <meta name="twitter:image:alt" content="Default Twitter Alt" />
  <!-- SEO:JSONLD:START -->
  <script type="application/ld+json">{}</script>
  <!-- SEO:JSONLD:END -->
</head>
<body>
  <!-- SEO:NOSCRIPT:START -->
  <noscript>Default noscript</noscript>
  <!-- SEO:NOSCRIPT:END -->
</body>
</html>`;

describe('src/seo/routes utility functions', () => {
  describe('getProjectRoutePath', () => {
    it('builds normalized /works/:appId paths for every desktop project', () => {
      for (const app of DESKTOP_APPS) {
        expect(getProjectRoutePath(app.id)).toBe(`/works/${app.id}`);
      }
    });
  });

  describe('parseProjectIdFromPath', () => {
    it('parses valid project IDs from canonical /works/:appId paths', () => {
      for (const app of DESKTOP_APPS) {
        expect(parseProjectIdFromPath(`/works/${app.id}`)).toBe(app.id);
      }
    });

    it('normalizes trailing slashes and uppercase characters', () => {
      expect(parseProjectIdFromPath('/works/pockettrades/')).toBe('pockettrades');
      expect(parseProjectIdFromPath('/works/chemquest///')).toBe('chemquest');
      expect(parseProjectIdFromPath('/WORKS/TypeDuel')).toBe('typeduel');
      expect(parseProjectIdFromPath('/Works/StudentFlow/')).toBe('studentflow');
    });

    it('returns null for non-project routes, unknown project slugs, or nested subpaths', () => {
      expect(parseProjectIdFromPath('/')).toBeNull();
      expect(parseProjectIdFromPath('/about')).toBeNull();
      expect(parseProjectIdFromPath('/works')).toBeNull();
      expect(parseProjectIdFromPath('/works/')).toBeNull();
      expect(parseProjectIdFromPath('/works/unknown-app')).toBeNull();
      expect(parseProjectIdFromPath('/works/chemquest/demo')).toBeNull();
      expect(parseProjectIdFromPath('/projects/chemquest')).toBeNull();
      expect(parseProjectIdFromPath('')).toBeNull();
    });
  });

  describe('getSeoRouteByPath', () => {
    it('resolves root, about, and works top-level routes with trailing-slash and case normalization', () => {
      const home = getSeoRouteByPath('/');
      expect(home).toBeDefined();
      expect(home?.path).toBe('/');
      expect(home?.canonicalUrl).toBe(`${SITE_ORIGIN}/`);

      const about = getSeoRouteByPath('/about');
      expect(about).toBeDefined();
      expect(about?.path).toBe('/about');
      expect(getSeoRouteByPath('/ABOUT/')).toEqual(about);

      const works = getSeoRouteByPath('/works');
      expect(works).toBeDefined();
      expect(works?.path).toBe('/works');
      expect(getSeoRouteByPath('/Works///')).toEqual(works);
    });

    it('resolves every project route by path and returns undefined for unknown paths', () => {
      for (const app of DESKTOP_APPS) {
        const route = getSeoRouteByPath(`/works/${app.id}`);
        expect(route).toBeDefined();
        expect(route?.appId).toBe(app.id);
        expect(route?.canonicalUrl).toBe(`${SITE_ORIGIN}/works/${app.id}`);
      }

      expect(getSeoRouteByPath('/nonexistent')).toBeUndefined();
      expect(getSeoRouteByPath('/works/nonexistent')).toBeUndefined();
      expect(getSeoRouteByPath('')).toBeUndefined();
    });
  });

  describe('getSeoRouteForState', () => {
    it('returns the Home SEO route when activeSection is null', () => {
      const route = getSeoRouteForState({ activeSection: null, activeDesktopApp: null });
      expect(route.path).toBe('/');
      expect(route.canonicalUrl).toBe(`${SITE_ORIGIN}/`);
    });

    it('returns the About SEO route when activeSection is "about" regardless of activeDesktopApp', () => {
      const route1 = getSeoRouteForState({ activeSection: 'about', activeDesktopApp: null });
      const route2 = getSeoRouteForState({
        activeSection: 'about',
        activeDesktopApp: 'chemquest',
      });
      expect(route1.path).toBe('/about');
      expect(route2.path).toBe('/about');
    });

    it('returns the Works index SEO route when activeSection is "works" and no app is selected', () => {
      const route = getSeoRouteForState({ activeSection: 'works', activeDesktopApp: null });
      expect(route.path).toBe('/works');
      expect(route.appId).toBeUndefined();
    });

    it('returns the dedicated project SEO route when activeSection is "works" and an app is active', () => {
      const appIds: DesktopAppId[] = [
        'pockettrades',
        'studentflow',
        'chemquest',
        'auvrynt',
        'typeduel',
        'tsukiai',
      ];
      for (const appId of appIds) {
        const route = getSeoRouteForState({
          activeSection: 'works',
          activeDesktopApp: appId,
        });
        expect(route.path).toBe(`/works/${appId}`);
        expect(route.appId).toBe(appId);
      }
    });
  });

  describe('applySeoToHtml & route metadata integrity', () => {
    it('defines valid metadata, OG dimensions, and Schema.org JSON-LD across ALL_SEO_ROUTES', () => {
      expect(PROJECT_SEO_ROUTES).toHaveLength(DESKTOP_APPS.length);
      expect(ALL_SEO_ROUTES).toHaveLength(3 + DESKTOP_APPS.length);

      for (const route of ALL_SEO_ROUTES) {
        expect(route.canonicalUrl.startsWith(SITE_ORIGIN)).toBe(true);
        expect(route.ogImage).toBe(DEFAULT_OG_IMAGE);
        expect(route.ogImageType).toBe(DEFAULT_OG_IMAGE_TYPE);
        expect(route.ogImageWidth).toBe(DEFAULT_OG_IMAGE_WIDTH);
        expect(route.ogImageHeight).toBe(DEFAULT_OG_IMAGE_HEIGHT);
        expect(route.twitterCard).toBe('summary_large_image');
        expect(route.jsonLd['@context']).toBe('https://schema.org');
        expect(Array.isArray(route.jsonLd['@graph'])).toBe(true);
      }
    });

    it('injects title, canonical, Open Graph, Twitter, JSON-LD, and noscript blocks into HTML', () => {
      const route = getSeoRouteForState({
        activeSection: 'works',
        activeDesktopApp: 'typeduel',
      });
      const output = applySeoToHtml(SAMPLE_HTML_TEMPLATE, route);

      expect(output).toContain(`<title>${route.title}</title>`);
      expect(output).toContain(`<link rel="canonical" href="${route.canonicalUrl}" />`);
      expect(output).toContain(`<meta name="description" content="${route.description}" />`);
      expect(output).toContain(`<meta property="og:site_name" content="${SITE_NAME}" />`);
      expect(output).toContain(`<meta property="og:url" content="${route.canonicalUrl}" />`);
      expect(output).toContain(`<meta property="og:title" content="${route.title}" />`);
      expect(output).toContain(`<meta name="twitter:card" content="summary_large_image" />`);
      expect(output).toContain(`<meta name="twitter:url" content="${route.canonicalUrl}" />`);
      expect(output).toContain('"MultiPlayer"');
      expect(output).toContain('href="/works/typeduel" aria-current="page"');
    });

    it('escapes special HTML characters in meta tags and escapes < in JSON-LD script blocks', () => {
      const customRoute: SeoRouteMeta = {
        ...getSeoRouteForState({ activeSection: null, activeDesktopApp: null }),
        title: 'Test & "Quote" <Script>',
        description: 'Desc with <tag> & "quotes"',
        jsonLd: {
          '@context': 'https://schema.org',
          unsafeText: '</script><script>evil()</script>',
        },
      };

      const output = applySeoToHtml(SAMPLE_HTML_TEMPLATE, customRoute);
      expect(output).toContain('<title>Test &amp; &quot;Quote&quot; &lt;Script&gt;</title>');
      expect(output).toContain(
        '<meta name="description" content="Desc with &lt;tag&gt; &amp; &quot;quotes&quot;" />',
      );
      expect(output).not.toContain('</script><script>evil()</script>');
      expect(output).toContain('\\u003c/script>');
    });
  });
});
