import type { ProcessNotificationJob } from '../../application/use-cases/process-notification-job.js';
import type { Logger } from '../../application/ports/misc.js';

/** Polls the outbox. stop() lets the in-flight job finish, then resolves. */
export class NotificationWorker {
  private running = false;
  private loop: Promise<void> | null = null;
  private wake: (() => void) | null = null;

  constructor(
    private readonly processJob: ProcessNotificationJob,
    private readonly logger: Logger,
    private readonly pollMs = 1000,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.loop = this.run();
  }

  async stop(): Promise<void> {
    this.running = false;
    this.wake?.();
    await this.loop;
  }

  private async run(): Promise<void> {
    while (this.running) {
      let idle = true;
      try {
        idle = (await this.processJob.execute()) === 'idle';
      } catch (e) {
        this.logger.error({ err: e instanceof Error ? e.message : 'unknown' }, 'notification worker iteration failed');
      }
      if (idle && this.running) await this.sleep(this.pollMs);
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const t = setTimeout(done, ms);
      this.wake = done;
      function done() { clearTimeout(t); resolve(); }
    });
  }
}
