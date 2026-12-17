import type { Logger } from '../../application/ports/misc.js';
import type { TelegramApi } from './telegram-api.js';

/** Long-polling for local development (no public URL needed). Updates go to `onUpdate`. */
export class TelegramPoller {
  private running = false;
  private loop: Promise<void> | null = null;
  private abort: AbortController | null = null;

  constructor(
    private readonly api: TelegramApi,
    private readonly onUpdate: (update: unknown) => Promise<void>,
    private readonly logger: Logger,
  ) {}

  async start(): Promise<void> {
    await this.api.call('deleteWebhook', {}, { skipLimiter: true }); // getUpdates is refused while a webhook is set
    this.running = true;
    this.loop = this.run();
  }

  async stop(): Promise<void> {
    this.running = false;
    this.abort?.abort();
    await this.loop;
  }

  private async run(): Promise<void> {
    let offset = 0;
    while (this.running) {
      try {
        const updates = await this.api.call<{ update_id: number }[]>(
          'getUpdates',
          { offset, timeout: 25, allowed_updates: ['callback_query'] },
          { skipLimiter: true, timeoutMs: 35_000 },
        );
        for (const u of updates) {
          offset = u.update_id + 1;
          try { await this.onUpdate(u); } catch { this.logger.error({}, 'update handler failed'); }
        }
      } catch {
        if (this.running) await new Promise((r) => setTimeout(r, 3000));
      }
    }
  }
}
