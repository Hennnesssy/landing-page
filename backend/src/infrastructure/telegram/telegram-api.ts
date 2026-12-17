import { NotifierError } from '../../domain/errors.js';
import type { TelegramRateLimiter } from './rate-limiter.js';

interface TelegramResponse<T> {
  ok: boolean;
  result?: T;
  error_code?: number;
  description?: string;
  parameters?: { retry_after?: number };
}

/**
 * Thin Bot API client. Error messages deliberately never include the URL (it contains the token)
 * or any request payload (personal data).
 */
export class TelegramApi {
  constructor(
    private readonly opts: {
      token: string;
      baseUrl: string;
      limiter: TelegramRateLimiter;
      timeoutMs?: number;
      fetchImpl?: typeof fetch;
    },
  ) {}

  async call<T>(method: string, params: Record<string, unknown>, rate: { chatId?: string; skipLimiter?: boolean; timeoutMs?: number } = {}): Promise<T> {
    if (!rate.skipLimiter) await this.opts.limiter.acquire(rate.chatId);

    const doFetch = this.opts.fetchImpl ?? fetch;
    let res: Response;
    try {
      res = await doFetch(`${this.opts.baseUrl}/bot${this.opts.token}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(params),
        signal: AbortSignal.timeout(rate.timeoutMs ?? this.opts.timeoutMs ?? 10_000),
      });
    } catch {
      throw new NotifierError(`Telegram ${method}: network error or timeout`, { retryable: true, errorCode: 'NETWORK' });
    }

    let body: TelegramResponse<T> | null = null;
    try { body = (await res.json()) as TelegramResponse<T>; } catch { /* non-JSON */ }

    if (res.ok && body?.ok) return body.result as T;

    const status = body?.error_code ?? res.status;
    const desc = (body?.description ?? '').toLowerCase();

    if (status === 429) {
      const retryAfter = body?.parameters?.retry_after ?? (Number(res.headers.get('retry-after')) || 5);
      this.opts.limiter.pause(retryAfter);
      throw new NotifierError(`Telegram ${method}: rate limited`, { retryable: true, retryAfterSec: retryAfter, errorCode: 'TG_429' });
    }
    if (status === 400 && desc.includes('message is not modified')) {
      throw new NotifierError(`Telegram ${method}: not modified`, { retryable: false, notModified: true, errorCode: 'TG_NOT_MODIFIED' });
    }
    if (status >= 500) {
      throw new NotifierError(`Telegram ${method}: server error ${status}`, { retryable: true, errorCode: `TG_${status}` });
    }
    // 400/401/403/404...: bad chat id, bot blocked/kicked, wrong token — retrying won't help.
    throw new NotifierError(`Telegram ${method}: rejected (${status})`, { retryable: false, errorCode: `TG_${status}` });
  }
}
