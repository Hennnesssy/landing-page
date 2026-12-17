export interface NotificationJob {
  id: number;
  leadId: string;
  chatId: string;
  kind: 'new' | 'edit';
  attempts: number;
}

/** Outbox of "render this lead into this chat" jobs. */
export interface NotificationQueue {
  /** No-op for a chat that already has a pending job for this lead (the job renders the latest state). */
  enqueue(leadId: string, chatIds: readonly string[], kind: 'new' | 'edit', now: Date): void;
  /** Oldest pending job whose retry time has come, or null. */
  nextDue(now: Date): NotificationJob | null;
  markSent(jobId: number, now: Date): void;
  markRetry(jobId: number, attempts: number, nextAttemptAt: Date, errorCode: string): void;
  markFailed(jobId: number, attempts: number, errorCode: string, now: Date): void;
  findMessageId(leadId: string, chatId: string): string | null;
  saveMessageId(leadId: string, chatId: string, messageId: string): void;
}
