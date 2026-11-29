import test from 'node:test';
import assert from 'node:assert/strict';
import { validateDiscordWebhookUrl } from '../api/send-letter';

test('validateDiscordWebhookUrl accepts valid Discord HTTPS webhook URLs', () => {
  const valid = validateDiscordWebhookUrl(
    'https://discord.com/api/webhooks/123456789012345678/abcDEF_123-xyz.456',
  );
  assert.ok(valid);
  assert.equal(valid.hostname, 'discord.com');

  const legacyHost = validateDiscordWebhookUrl(
    'https://discordapp.com/api/v10/webhooks/9876543210/token_value-99',
  );
  assert.ok(legacyHost);

  const quoted = validateDiscordWebhookUrl(
    '"https://discord.com/api/webhooks/123456789012345678/abcDEF_123-xyz.456"',
  );
  assert.ok(quoted);
  assert.equal(quoted.hostname, 'discord.com');

  const prefixedAndTrailing = validateDiscordWebhookUrl(
    'DISCORD_WEBHOOK_URL=<https://discord.com/api/webhooks/123456789012345678/abcDEF_123-xyz.456/>\n',
  );
  assert.ok(prefixedAndTrailing);
  assert.equal(
    prefixedAndTrailing.pathname,
    '/api/webhooks/123456789012345678/abcDEF_123-xyz.456',
  );

  const schemeLess = validateDiscordWebhookUrl(
    'discord.com/api/webhooks/123456789012345678/abcDEF_123-xyz.456',
  );
  assert.ok(schemeLess);
  assert.equal(schemeLess.protocol, 'https:');

  const invisibleChars = validateDiscordWebhookUrl(
    '\uFEFFhttps://discord.com/api/webhooks/123456789012345678/abcDEF\u200B_123-xyz.456\\n',
  );
  assert.ok(invisibleChars);
  assert.equal(
    invisibleChars.pathname,
    '/api/webhooks/123456789012345678/abcDEF_123-xyz.456',
  );
});

test('validateDiscordWebhookUrl rejects non-HTTPS, non-Discord, or invalid webhook paths', () => {
  assert.equal(validateDiscordWebhookUrl(''), null);
  assert.equal(
    validateDiscordWebhookUrl('http://discord.com/api/webhooks/12345/token'),
    null,
  );
  assert.equal(
    validateDiscordWebhookUrl('https://example.com/api/webhooks/12345/token'),
    null,
  );
  assert.equal(
    validateDiscordWebhookUrl('https://discord.com/channels/12345/67890'),
    null,
  );
});
