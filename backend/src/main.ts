/**
 * Composition root: the only place where concrete adapters are chosen and wired to use cases.
 * Dependencies point inward: interface -> application -> domain; infrastructure implements application ports.
 */
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { CreateLead } from './application/use-cases/create-lead.js';
import { DEFAULT_RETRY_POLICY, ProcessNotificationJob } from './application/use-cases/process-notification-job.js';
import { PurgeOldLeads } from './application/use-cases/purge-old-leads.js';
import { UpdateLeadStatus } from './application/use-cases/update-lead-status.js';
import type { Clock, IdGenerator } from './application/ports/misc.js';
import { TurnstileVerifier } from './infrastructure/captcha/turnstile-verifier.js';
import { ConfigError, loadConfig } from './infrastructure/config.js';
import { openDatabase, runMigrations } from './infrastructure/db/client.js';
import { SqliteLeadRepository } from './infrastructure/db/sqlite-lead-repository.js';
import { SqliteNotificationQueue } from './infrastructure/db/sqlite-notification-queue.js';
import { SqliteUnitOfWork } from './infrastructure/db/sqlite-unit-of-work.js';
import { asPort, createPino } from './infrastructure/logger.js';
import { startRetentionJob } from './infrastructure/scheduler/retention-job.js';
import { HmacFormTokenService } from './infrastructure/security/hmac-form-token.js';
import { NotificationWorker } from './infrastructure/telegram/notification-worker.js';
import { TelegramPoller } from './infrastructure/telegram/polling.js';
import { TelegramRateLimiter } from './infrastructure/telegram/rate-limiter.js';
import { TelegramApi } from './infrastructure/telegram/telegram-api.js';
import { TelegramNotifier } from './infrastructure/telegram/telegram-notifier.js';
import { buildServer } from './interface/http/server.js';
import { TelegramUpdateHandler } from './interface/telegram/update-handler.js';

async function main() {
  let config;
  try {
    config = loadConfig();
  } catch (e) {
    console.error(e instanceof ConfigError ? e.message : e);
    process.exit(1);
  }

  const pino = createPino(config.LOG_LEVEL, config.NODE_ENV === 'development' && process.stdout.isTTY);
  const logger = asPort(pino);

  // --- infrastructure -------------------------------------------------------
  const database = openDatabase(config.DATABASE_PATH);
  runMigrations(database.db, fileURLToPath(new URL('../drizzle', import.meta.url)));
  pino.info('database ready, migrations applied');

  const clock: Clock = { now: () => new Date() };
  const ids: IdGenerator = { next: () => randomUUID() };
  const uow = new SqliteUnitOfWork(database.db);
  const leads = new SqliteLeadRepository(database.db);
  const queue = new SqliteNotificationQueue(database.db);

  const telegramApi = new TelegramApi({ token: config.TELEGRAM_BOT_TOKEN, baseUrl: config.TELEGRAM_API_BASE, limiter: new TelegramRateLimiter() });
  const notifier = new TelegramNotifier(telegramApi);
  const captcha = new TurnstileVerifier({
    secret: config.TURNSTILE_SECRET_KEY,
    verifyUrl: config.TURNSTILE_VERIFY_URL,
    expectedHostname: config.TURNSTILE_EXPECTED_HOSTNAME,
    logger,
  });
  const formTokens = new HmacFormTokenService(config.FORM_TOKEN_SECRET, clock);

  // --- application ----------------------------------------------------------
  const createLead = new CreateLead({
    uow, captcha, formTokens, clock, ids, logger,
    config: {
      minFillSeconds: config.FORM_MIN_FILL_SECONDS,
      maxTokenAgeSeconds: 2 * 3600,
      dedupWindowMinutes: config.DEDUP_WINDOW_MINUTES,
      adminChatIds: config.TELEGRAM_ADMIN_CHAT_IDS,
      defaultPhoneRegion: config.DEFAULT_PHONE_REGION,
    },
  });
  const updateLeadStatus = new UpdateLeadStatus({
    uow, clock, logger,
    adminUserIds: config.TELEGRAM_ADMIN_USER_IDS,
    adminChatIds: config.TELEGRAM_ADMIN_CHAT_IDS,
  });
  const processJob = new ProcessNotificationJob({
    queue, leads, notifier, clock, logger,
    policy: { ...DEFAULT_RETRY_POLICY, maxAttempts: config.TELEGRAM_MAX_RETRIES },
  });
  const purgeOldLeads = new PurgeOldLeads({ leads, clock, logger, retentionDays: config.LEAD_RETENTION_DAYS });

  // --- interface ------------------------------------------------------------
  const telegramHandler = new TelegramUpdateHandler({ updateLeadStatus, notifier, logger });
  const app = await buildServer({
    logger: pino,
    siteOrigin: config.SITE_ORIGIN,
    trustProxy: config.TRUST_PROXY,
    createLead,
    formTokens,
    telegramHandler,
    telegramWebhookSecret: config.TELEGRAM_WEBHOOK_SECRET,
    healthCheck: () => database.sqlite.prepare('SELECT 1').get() !== undefined,
    rateLimits: {
      perIpMax: config.RATE_LIMIT_PER_IP_MAX,
      perIpWindowMs: config.RATE_LIMIT_PER_IP_WINDOW_MINUTES * 60_000,
      globalMax: config.RATE_LIMIT_GLOBAL_MAX,
      globalWindowMs: config.RATE_LIMIT_GLOBAL_WINDOW_MINUTES * 60_000,
    },
  });

  // --- background work ------------------------------------------------------
  const worker = new NotificationWorker(processJob, logger);
  worker.start();
  const stopRetention = startRetentionJob(purgeOldLeads, logger);
  const poller = config.TELEGRAM_MODE === 'polling' ? new TelegramPoller(telegramApi, (u) => telegramHandler.handle(u), logger) : null;

  await app.listen({ port: config.PORT, host: '0.0.0.0' });
  await poller?.start();
  pino.info({ mode: config.TELEGRAM_MODE }, 'telegram button handling active');

  // --- graceful shutdown ----------------------------------------------------
  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    pino.info({ signal }, 'shutting down');
    const force = setTimeout(() => { pino.error('shutdown timed out, forcing exit'); process.exit(1); }, 15_000);
    force.unref();
    try {
      await app.close();          // stop accepting, finish in-flight requests
      stopRetention();
      await poller?.stop();
      await worker.stop();        // let the current Telegram job finish
      database.close();
      pino.info('shutdown complete');
      process.exit(0);
    } catch (e) {
      pino.error({ err: e instanceof Error ? e.message : 'unknown' }, 'error during shutdown');
      process.exit(1);
    }
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((e) => {
  console.error('Fatal startup error:', e instanceof Error ? e.message : e);
  process.exit(1);
});
