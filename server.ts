import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load local .env files if present (Node 20.12+ built-in, ignored cleanly when absent)
const loadEnv = (process as NodeJS.Process & { loadEnvFile?: (p?: string) => void }).loadEnvFile;
if (typeof loadEnv === 'function') {
  for (const envFile of ['.env', '.env.local']) {
    try {
      loadEnv(path.resolve(__dirname, envFile));
    } catch {
      // Ignore missing env file
    }
  }
}

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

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

// Sliding-window per-IP rate limit: max 5 letters per 10 minutes
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_REQUESTS = 5;
const rateBuckets = new Map<string, number[]>();

// Visitor counter seeded at 2545 so the first recorded visit shows 2,546 visitors
const VISITOR_SEED = 2545;
const VISITOR_DATA_DIR = path.resolve(__dirname, '.data');
const VISITOR_FILE_PATH = path.resolve(VISITOR_DATA_DIR, 'visitors.json');
let visitorCountCache: number | null = null;
let visitorWriteQueue: Promise<void> = Promise.resolve();

async function loadVisitorCount(): Promise<number> {
  if (visitorCountCache !== null) return visitorCountCache;
  try {
    const raw = await fs.readFile(VISITOR_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as { count?: unknown };
    const count =
      typeof parsed?.count === 'number' && Number.isFinite(parsed.count) && parsed.count >= VISITOR_SEED
        ? Math.floor(parsed.count)
        : VISITOR_SEED;
    visitorCountCache = count;
    return count;
  } catch {
    visitorCountCache = VISITOR_SEED;
    return VISITOR_SEED;
  }
}

async function incrementVisitorCount(): Promise<number> {
  let nextCount = VISITOR_SEED + 1;
  visitorWriteQueue = visitorWriteQueue.then(async () => {
    const current = await loadVisitorCount();
    nextCount = current + 1;
    visitorCountCache = nextCount;
    try {
      await fs.mkdir(VISITOR_DATA_DIR, { recursive: true });
      await fs.writeFile(VISITOR_FILE_PATH, JSON.stringify({ count: nextCount }), 'utf8');
    } catch {
      // Keep updated in-memory count even if ephemeral disk is read-only
    }
  });
  await visitorWriteQueue;
  return nextCount;
}

function parseDiscordWebhookUrl(rawUrl: string): { url: URL | null; reason?: string } {
  let cleaned = rawUrl
    .replace(INVISIBLE_AND_SPACE_RE, '')
    .replace(/^(?:\\r|\\n)+|(?:\\r|\\n)+$/g, '')
    .replace(/^DISCORD_WEBHOOK_URL=/i, '')
    .replace(/^['"<]+/, '')
    .replace(/['">]+$/, '');
  if (!cleaned) return { url: null, reason: 'missing' };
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

async function sendViaDiscord(webhookUrl: URL, from: string, message: string): Promise<boolean> {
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
    return upstream.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  app.get('/api/visitors', async (_req: Request, res: Response) => {
    const count = await loadVisitorCount();
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ count: Math.max(VISITOR_SEED + 1, count) });
  });

  app.post('/api/visitors', async (_req: Request, res: Response) => {
    const count = await incrementVisitorCount();
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ count });
  });

  app.post('/api/send-letter', async (req: Request, res: Response) => {
    const { url: webhookUrl, reason } = parseDiscordWebhookUrl(process.env.DISCORD_WEBHOOK_URL || '');
    if (!webhookUrl) {
      res.status(503).json({
        error:
          reason === 'missing'
            ? 'Letter delivery is not configured yet (missing DISCORD_WEBHOOK_URL on server).'
            : reason || 'Server DISCORD_WEBHOOK_URL is invalid. Expected a Discord HTTPS webhook URL.',
      });
      return;
    }

    const body = req.body as { from?: unknown; message?: unknown } | undefined;
    const rawFrom = typeof body?.from === 'string' ? body.from : '';
    const rawMessage = typeof body?.message === 'string' ? body.message : '';
    const from = rawFrom.replace(/[\r\n\u0000-\u001f]+/g, ' ').trim();
    const message = rawMessage.replace(/\u0000/g, '').trim();

    if (!from || from.length > 120) {
      res.status(400).json({ error: 'Please enter your name or email (max 120 characters).' });
      return;
    }
    if (!message || message.length > 2000) {
      res.status(400).json({ error: 'Please enter a message (max 2000 characters).' });
      return;
    }

    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkRateLimit(clientIp, Date.now())) {
      res.status(429).json({ error: 'Too many letters sent recently. Please wait a few minutes.' });
      return;
    }

    const delivered = await sendViaDiscord(webhookUrl, from, message);
    if (!delivered) {
      res.status(502).json({
        error: 'Could not deliver letter to Discord webhook right now. Please try again.',
      });
      return;
    }

    res.status(200).json({ ok: true });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders(res, filePath) {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (/[.-][A-Za-z0-9_-]{8,}\.(js|css)$/.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (/\.(glb|gltf|webp|png|jpg|jpeg|svg|woff2|mp3|ogg|wav)$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=604800');
          }
        },
      }),
    );
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
