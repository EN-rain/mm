import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { DESKTOP_APPS } from '../src/components/desktop/types';
import {
  ALL_SEO_ROUTES,
  PROJECT_SEO_ROUTES,
  SITE_ORIGIN,
  applySeoToHtml,
  getProjectRoutePath,
  getSeoRouteByPath,
  getSeoRouteForState,
  parseProjectIdFromPath,
} from '../src/seo/routes';

test('every desktop project has a dedicated SEO route with valid OG, Twitter, and length budgets', () => {
  assert.equal(PROJECT_SEO_ROUTES.length, DESKTOP_APPS.length);

  for (const app of DESKTOP_APPS) {
    const routePath = getProjectRoutePath(app.id);
    const route = getSeoRouteByPath(routePath);
    assert.ok(route, `Missing SEO route for ${app.id}`);
    assert.equal(route.canonicalUrl, `${SITE_ORIGIN}${routePath}`);
    assert.equal(parseProjectIdFromPath(routePath), app.id);
    assert.equal(parseProjectIdFromPath(`${routePath}/`), app.id);

    // SEO title & meta description length best practices
    assert.ok(
      route.title.length >= 30 && route.title.length <= 60,
      `Title length out of optimal 30-60 range for ${app.id}: ${route.title.length}`,
    );
    assert.ok(
      route.description.length >= 120 && route.description.length <= 165,
      `Description length out of optimal 120-165 range for ${app.id}: ${route.description.length}`,
    );
    assert.equal(route.twitterCard, 'summary_large_image');
    assert.ok(route.ogImage.startsWith('https://'));
    assert.ok(route.ogImageAlt.length > 20);
  }
});

test('applySeoToHtml injects per-project Open Graph, Twitter, canonical, and JSON-LD into index.html', () => {
  const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  const chemRoute = getSeoRouteForState({ activeSection: 'works', activeDesktopApp: 'chemquest' });
  const rendered = applySeoToHtml(indexHtml, chemRoute);

  assert.match(rendered, /<title>ChemQuest – Chemistry Learning RPG \| Edrian Nieves<\/title>/);
  assert.match(rendered, /<link rel="canonical" href="https:\/\/en-rain\.tech\/works\/chemquest" \/>/);
  assert.match(rendered, /<meta property="og:url" content="https:\/\/en-rain\.tech\/works\/chemquest" \/>/);
  assert.match(rendered, /<meta property="og:title" content="ChemQuest – Chemistry Learning RPG \| Edrian Nieves" \/>/);
  assert.match(rendered, /<meta name="twitter:card" content="summary_large_image" \/>/);
  assert.match(rendered, /<meta name="twitter:url" content="https:\/\/en-rain\.tech\/works\/chemquest" \/>/);
  assert.match(rendered, /<meta name="twitter:title" content="ChemQuest – Chemistry Learning RPG \| Edrian Nieves" \/>/);
  assert.match(rendered, /"VideoGame"/);
  assert.match(rendered, /<h1>ChemQuest — Chemistry learning RPG<\/h1>/);
});

test('all SEO routes exist in sitemap.xml with matching canonical URLs', () => {
  const sitemap = fs.readFileSync(path.resolve(process.cwd(), 'public/sitemap.xml'), 'utf8');
  for (const route of ALL_SEO_ROUTES) {
    assert.ok(
      sitemap.includes(`<loc>${route.canonicalUrl}</loc>`),
      `Missing ${route.canonicalUrl} in public/sitemap.xml`,
    );
  }
});
