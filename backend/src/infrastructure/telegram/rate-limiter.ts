export interface Timer {
  now(): number;
  sleep(ms: number): Promise<void>;
}
export const realTimer: Timer = { now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };

/**
 * Telegram limits: ~30 msg/s overall, 1 msg/s per private chat, 20 msg/min per group.
 * We stay a little under (25/s). `pause()` is used when Telegram answers 429.
 */
export class TelegramRateLimiter {
  private global: number[] = [];
  private perChat = new Map<string, number[]>();
  private pausedUntil = 0;

  constructor(
    private readonly timer: Timer = realTimer,
    private readonly limits = { globalPerSec: 25, privatePerSec: 1, groupPerMin: 20 },
  ) {}

  pause(seconds: number) {
    this.pausedUntil = Math.max(this.pausedUntil, this.timer.now() + seconds * 1000);
  }

  /** Resolves when a request to `chatId` (omit for chat-less calls) may be made, and records it. */
  async acquire(chatId?: string): Promise<void> {
    for (;;) {
      const now = this.timer.now();
      const wait = Math.max(this.pausedUntil - now, this.waitFor(this.global, 1000, this.limits.globalPerSec, now), this.chatWait(chatId, now));
      if (wait <= 0) break;
      await this.timer.sleep(Math.ceil(wait));
    }
    const now = this.timer.now();
    this.global.push(now);
    if (chatId) this.perChat.set(chatId, [...(this.perChat.get(chatId) ?? []), now]);
  }

  private chatWait(chatId: string | undefined, now: number): number {
    if (!chatId) return 0;
    const hist = this.perChat.get(chatId) ?? [];
    const isGroup = chatId.startsWith('-');
    return isGroup ? this.waitFor(hist, 60_000, this.limits.groupPerMin, now) : this.waitFor(hist, 1000, this.limits.privatePerSec, now);
  }

  /** ms to wait until fewer than `max` entries fall inside the sliding window. Prunes old entries. */
  private waitFor(hist: number[], windowMs: number, max: number, now: number): number {
    while (hist.length && hist[0]! <= now - windowMs) hist.shift();
    return hist.length < max ? 0 : hist[hist.length - max]! + windowMs - now;
  }
}
