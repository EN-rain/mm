const ALLOWED_DISCORD_HOSTS = new Set([
  'discord.com',
  'discordapp.com',
  'ptb.discord.com',
  'canary.discord.com',
]);
const DISCORD_WEBHOOK_PATH_RE = /^\/api\/(?:v\d+\/)?webhooks\/\d+\/[A-Za-z0-9._-]+$/;

const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_REQUESTS = 5;
const rateBuckets = new Map<string, number[]>();

export function validateDiscordWebhookUrl(rawUrl: string): URL | null {
  const trimmed = rawUrl.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (!ALLOWED_DISCORD_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    if (!DISCORD_WEBHOOK_PATH_RE.test(parsed.pathname)) return null;
    return parsed;
  } catch {
    return null;
  }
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
  const rawWebhook = (process.env.DISCORD_WEBHOOK_URL || '').trim();
  if (!rawWebhook) {
    return jsonResponse(
      { error: 'Letter delivery is not configured yet (missing DISCORD_WEBHOOK_URL on server).' },
      503,
    );
  }
  const webhookUrl = validateDiscordWebhookUrl(rawWebhook);
  if (!webhookUrl) {
    return jsonResponse(
      { error: 'Server DISCORD_WEBHOOK_URL is invalid. Expected a Discord HTTPS webhook URL.' },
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
