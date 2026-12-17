/** One-off: registers the webhook with Telegram. Usage: npm run telegram:set-webhook */
import { ConfigError, loadConfig } from '../infrastructure/config.js';

async function main() {
  let c;
  try { c = loadConfig(); } catch (e) { console.error(e instanceof ConfigError ? e.message : e); process.exit(1); }
  if (!c.PUBLIC_BASE_URL) { console.error('PUBLIC_BASE_URL is required'); process.exit(1); }

  const url = `${c.PUBLIC_BASE_URL}/api/telegram/webhook`;
  const res = await fetch(`${c.TELEGRAM_API_BASE}/bot${c.TELEGRAM_BOT_TOKEN}/setWebhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url, secret_token: c.TELEGRAM_WEBHOOK_SECRET, allowed_updates: ['callback_query'], drop_pending_updates: true }),
  });
  const body = (await res.json()) as { ok: boolean; description?: string };
  console.log(body.ok ? `Webhook set to ${url}` : `Telegram refused: ${body.description}`);
  process.exit(body.ok ? 0 : 1);
}

void main();
