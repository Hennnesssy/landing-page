import { pino, type Logger as PinoLogger } from 'pino';
import type { Logger } from '../application/ports/misc.js';

/** Request bodies, auth headers and cookies are never logged. */
export const REDACT_PATHS = [
  'req.headers.authorization', 'req.headers.cookie', 'req.headers["x-telegram-bot-api-secret-token"]',
  'body', '*.body', 'name', 'phone', 'telegram', 'message', 'token', 'captchaToken', 'formToken',
];

export function createPino(level: string, pretty = false): PinoLogger {
  return pino({
    level,
    // Only method + path (no query string, no IP, no headers) are logged per request.
    serializers: {
      req: (r: { method?: string; url?: string }) => ({ method: r.method, path: (r.url ?? '').split('?')[0] }),
      res: (r: { statusCode?: number }) => ({ statusCode: r.statusCode }),
    },
    redact: { paths: REDACT_PATHS, censor: '[redacted]' },
    ...(pretty ? { transport: { target: 'pino-pretty', options: { colorize: true } } } : {}),
  });
}

export const asPort = (l: PinoLogger): Logger => ({
  info: (o, m) => l.info(o, m),
  warn: (o, m) => l.warn(o, m),
  error: (o, m) => l.error(o, m),
});
