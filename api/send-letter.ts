const ALLOWED_DISCORD_HOSTS = new Set([
  'discord.com',
  'www.discord.com',
  'discordapp.com',
  'www.discordapp.com',
  'ptb.discord.com',
  'ptb.discordapp.com',
  'canary.discord.com',
  'canary.discordapp.com',
]);
const DISCORD_WEBHOOK_PATH_RE = /^\/api\/(?:v\d+\/)?webhooks\/\d+\/[A-Za-z0-9._~%-]+\/?$/;
const INVISIBLE_AND_SPACE_RE =
  /[\u0000-\u0020\u007f-\u00a0\u1680\u180e\u2000-\u200f\u2028-\u202f\u205f\u2060-\u206f\u3000\ufeff]+/g;

const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_REQUESTS = 5;
const rateBuckets = new Map<string, number[]>();

export function parseDiscordWebhookUrl(rawUrl: string): { url: URL | null; reason?: string } {
  let cleaned = rawUrl
    .replace(INVISIBLE_AND_SPACE_RE, '')
    .replace(/^(?:\\r|\\n)+|(?:\\r|\\n)+$/g, '')
    .replace(/^DISCORD_WEBHOOK_URL=/i, '')
    .replace(/^['"<]+/, '')
    .replace(/['">]+$/, '');

  if (!cleaned) {
    return { url: null, reason: 'missing' };
  }

  if (/^(?:(?:www|ptb|canary)\.)?discord(?:app)?\.com\//i.test(cleaned)) {
    cleaned = `https://${cleaned}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    return {
      url: null,
      reason: `Server DISCORD_WEBHOOK_URL is not a valid URL (length ${cleaned.length}). Re-copy the Webhook URL from Discord.`,
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      url: null,
      reason: `Server DISCORD_WEBHOOK_URL must use https:// (got ${parsed.protocol}).`,
    };
  }

  if (!ALLOWED_DISCORD_HOSTS.has(parsed.hostname.toLowerCase())) {
    return {
      url: null,
      reason: `Server DISCORD_WEBHOOK_URL must point to discord.com (got ${parsed.hostname}).`,
    };
  }

  if (!DISCORD_WEBHOOK_PATH_RE.test(parsed.pathname)) {
    const segments = parsed.pathname.split('/').filter(Boolean).length;
    return {
      url: null,
      reason: `Server DISCORD_WEBHOOK_URL path is invalid (${segments} segments; expected /api/webhooks/{id}/{token}).`,
    };
  }

  if (parsed.pathname.endsWith('/')) {
    parsed.pathname = parsed.pathname.slice(0, -1);
  }

  return { url: parsed };
}

export function validateDiscordWebhookUrl(rawUrl: string): URL | null {
  return parseDiscordWebhookUrl(rawUrl).url;
}

function checkRateLimit(clientKey: string, now: number): boolean {
  if (rateBuckets.size > 4000) {
    for (const [key, timestamps] of rateBuckets.entries()) {
      const fresh = timestamps.filter((t) => now - t < RATE_WINDOW_MS);
      if (fresh.length === 0) rateBuckets.delete(key);
      else rateBuckets.set(key, fresh);
    }
  }
  const existing = rateBuckets.get(clientKey) ?? [];
  const recent = existing.filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX_REQUESTS) {
    rateBuckets.set(clientKey, recent);
    return false;
  }
  recent.push(now);
  rateBuckets.set(clientKey, recent);
  return true;
}

function jsonResponse(payload: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

export async function POST(request: Request): Promise<Response> {
  const { url: webhookUrl, reason } = parseDiscordWebhookUrl(process.env.DISCORD_WEBHOOK_URL || '');
  if (!webhookUrl) {
    return jsonResponse(
      {
        error:
          reason === 'missing'
            ? 'Letter delivery is not configured yet (missing DISCORD_WEBHOOK_URL on server).'
            : reason || 'Server DISCORD_WEBHOOK_URL is invalid. Expected a Discord HTTPS webhook URL.',
      },
      503,
    );
  }

  let body: { from?: unknown; message?: unknown } | null = null;
  try {
    const rawText = await request.text();
    if (rawText.length > 16_384) {
      return jsonResponse({ error: 'Request payload is too large.' }, 413);
    }
    body = JSON.parse(rawText) as { from?: unknown; message?: unknown };
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const rawFrom = typeof body?.from === 'string' ? body.from : '';
  const rawMessage = typeof body?.message === 'string' ? body.message : '';
  const from = rawFrom.replace(/[\r\n\u0000-\u001f]+/g, ' ').trim();
  const message = rawMessage.replace(/\u0000/g, '').trim();

  if (!from || from.length > 120) {
    return jsonResponse({ error: 'Please enter your name or email (max 120 characters).' }, 400);
  }
  if (!message || message.length > 2000) {
    return jsonResponse({ error: 'Please enter a message (max 2000 characters).' }, 400);
  }

  const forwardedFor = request.headers.get('x-forwarded-for') || '';
  const clientIp = forwardedFor.split(',')[0]?.trim() || 'unknown';
  if (!checkRateLimit(clientIp, Date.now())) {
    return jsonResponse(
      { error: 'Too many letters sent recently. Please wait a few minutes.' },
      429,
    );
  }

  const discordPayload = {
    username: 'Portfolio Letterbox',
    allowed_mentions: { parse: [] as string[] },
    embeds: [
      {
        title: 'New Portfolio Letter',
        color: 0xc97b96,
        description: message,
        fields: [{ name: 'From', value: from, inline: false }],
        timestamp: new Date().toISOString(),
      },
    ],
  };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);
  try {
    const upstream = await fetch(webhookUrl.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(discordPayload),
      signal: controller.signal,
    });
    await upstream.body?.cancel().catch(() => {});
    if (!upstream.ok) {
      return jsonResponse(
        { error: 'Could not deliver letter to Discord webhook right now. Please try again.' },
        502,
      );
    }
  } catch {
    return jsonResponse(
      { error: 'Could not deliver letter to Discord webhook right now. Please try again.' },
      502,
    );
  } finally {
    clearTimeout(timeoutId);
  }

  return jsonResponse({ ok: true }, 200);
}
