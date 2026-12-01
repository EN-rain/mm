import { SITE_NAME, type SeoRouteMeta } from './routes';

let lastJsonLdRef: Record<string, unknown> | null = null;
let lastJsonLdText = '';

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  let el = document.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  if (el.content !== content) {
    el.content = content;
  }
}

function upsertCanonical(href: string): void {
  let el = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!el) {
    el = document.createElement('link');
    el.rel = 'canonical';
    document.head.appendChild(el);
  }
  if (el.href !== href) {
    el.href = href;
  }
}

function upsertJsonLd(data: Record<string, unknown>): void {
  let el = document.querySelector<HTMLScriptElement>('script[type="application/ld+json"]');
  if (!el) {
    el = document.createElement('script');
    el.type = 'application/ld+json';
    document.head.appendChild(el);
  }
  if (data !== lastJsonLdRef || !lastJsonLdText) {
    lastJsonLdRef = data;
    lastJsonLdText = JSON.stringify(data);
  }
  if (el.textContent !== lastJsonLdText) {
    el.textContent = lastJsonLdText;
  }
}

/**
 * Synchronizes document title, description, canonical link, Open Graph,
 * Twitter Cards, and Schema.org JSON-LD during client-side navigation.
 */
export function applySeoToDocument(
  route: SeoRouteMeta,
  overrides?: { title?: string },
): void {
  const title = overrides?.title ?? route.title;
  if (document.title !== title) {
    document.title = title;
  }
  upsertCanonical(route.canonicalUrl);
  upsertMeta('name', 'description', route.description);

  // Open Graph
  upsertMeta('property', 'og:type', route.ogType);
  upsertMeta('property', 'og:site_name', SITE_NAME);
  upsertMeta('property', 'og:url', route.canonicalUrl);
  upsertMeta('property', 'og:title', title);
  upsertMeta('property', 'og:description', route.description);
  upsertMeta('property', 'og:image', route.ogImage);
  upsertMeta('property', 'og:image:secure_url', route.ogImage);
  upsertMeta('property', 'og:image:type', route.ogImageType);
  upsertMeta('property', 'og:image:width', String(route.ogImageWidth));
  upsertMeta('property', 'og:image:height', String(route.ogImageHeight));
  upsertMeta('property', 'og:image:alt', route.ogImageAlt);

  // Twitter / X Card
  upsertMeta('name', 'twitter:card', route.twitterCard);
  upsertMeta('name', 'twitter:url', route.canonicalUrl);
  upsertMeta('name', 'twitter:title', title);
  upsertMeta('name', 'twitter:description', route.description);
  upsertMeta('name', 'twitter:image', route.ogImage);
  upsertMeta('name', 'twitter:image:alt', route.ogImageAlt);

  // Schema.org JSON-LD
  upsertJsonLd(route.jsonLd);
}
