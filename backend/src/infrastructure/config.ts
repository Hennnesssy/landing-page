import { z } from 'zod';

const csv = (re: RegExp, label: string) =>
  z.string().transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean))
    .pipe(z.array(z.string().regex(re, `each ${label} must match ${re}`)).min(1, `at least one ${label} is required`));

const int = (def: number, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  z.coerce.number().int().min(min).max(max).default(def);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: int(3000, 1, 65535),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_PATH: z.string().min(1).default('/app/data/leads.db'),
  SITE_ORIGIN: z.string().url().transform((u) => new URL(u).origin),
  PUBLIC_BASE_URL: z.string().url().transform((u) => u.replace(/\/+$/, '')).optional(),
  /** Number of reverse proxies in front of the API (nginx = 1). */
  TRUST_PROXY: int(1, 0, 5),

  TELEGRAM_BOT_TOKEN: z.string().regex(/^\d+:[A-Za-z0-9_-]{20,}$/, 'must look like 123456:ABC...'),
  TELEGRAM_ADMIN_CHAT_IDS: csv(/^-?\d+$/, 'chat id'),
  TELEGRAM_ADMIN_USER_IDS: csv(/^\d+$/, 'user id'),
  TELEGRAM_WEBHOOK_SECRET: z.string().regex(/^[A-Za-z0-9_-]{16,256}$/, '16-256 chars: letters, digits, _ or -'),
  TELEGRAM_MODE: z.enum(['webhook', 'polling']).default('webhook'),
  TELEGRAM_API_BASE: z.string().url().default('https://api.telegram.org').transform((u) => u.replace(/\/+$/, '')),
  TELEGRAM_MAX_RETRIES: int(8, 1, 50),

  TURNSTILE_SECRET_KEY: z.string().min(1),
  TURNSTILE_EXPECTED_HOSTNAME: z.string().min(1).optional(),
  TURNSTILE_VERIFY_URL: z.string().url().default('https://challenges.cloudflare.com/turnstile/v0/siteverify'),
  FORM_TOKEN_SECRET: z.string().min(32, 'must be at least 32 characters'),
  FORM_MIN_FILL_SECONDS: int(3, 0, 600),

  RATE_LIMIT_PER_IP_MAX: int(3, 1),
  RATE_LIMIT_PER_IP_WINDOW_MINUTES: int(10, 1),
  RATE_LIMIT_GLOBAL_MAX: int(100, 1),
  RATE_LIMIT_GLOBAL_WINDOW_MINUTES: int(60, 1),

  DEDUP_WINDOW_MINUTES: int(30, 0),
  LEAD_RETENTION_DAYS: int(90, 1),
  DEFAULT_PHONE_REGION: z.string().regex(/^[A-Z]{2}$/, 'ISO 3166-1 alpha-2, e.g. US').default('US'),
}).superRefine((c, ctx) => {
  if (c.TELEGRAM_MODE === 'webhook' && !c.PUBLIC_BASE_URL) {
    ctx.addIssue({ code: 'custom', path: ['PUBLIC_BASE_URL'], message: 'required when TELEGRAM_MODE=webhook' });
  }
  if (c.NODE_ENV === 'production') {
    if (c.PUBLIC_BASE_URL && !c.PUBLIC_BASE_URL.startsWith('https://')) ctx.addIssue({ code: 'custom', path: ['PUBLIC_BASE_URL'], message: 'must be https in production' });
    if (!c.SITE_ORIGIN.startsWith('https://')) ctx.addIssue({ code: 'custom', path: ['SITE_ORIGIN'], message: 'must be https in production' });
  }
});

export type Config = z.output<typeof schema>;

export class ConfigError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Invalid configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

/** Validates the environment. Error text lists keys and reasons only, never the values. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const r = schema.safeParse(env);
  if (!r.success) {
    throw new ConfigError(r.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`));
  }
  return r.data;
}
