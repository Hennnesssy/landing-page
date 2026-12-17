import type { preHandlerAsyncHookHandler } from 'fastify';
import { RateLimitError } from '../../../domain/errors.js';

/** Fixed-window cap across all clients — a backstop against distributed floods. */
export function createGlobalRateLimit(opts: { max: number; windowMs: number; now?: () => number }): preHandlerAsyncHookHandler {
  const now = opts.now ?? Date.now;
  let windowStart = now();
  let count = 0;

  return async () => {
    const t = now();
    if (t - windowStart >= opts.windowMs) { windowStart = t; count = 0; }
    if (++count > opts.max) throw new RateLimitError((windowStart + opts.windowMs - t) / 1000);
  };
}
