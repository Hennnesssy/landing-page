import { and, asc, eq, lte } from 'drizzle-orm';
import type { NotificationJob, NotificationQueue } from '../../application/ports/notification-queue.js';
import type { DbOrTx } from './client.js';
import { leadMessages, notificationJobs as jobs } from './schema.js';

export class SqliteNotificationQueue implements NotificationQueue {
  constructor(private readonly db: DbOrTx) {}

  enqueue(leadId: string, chatIds: readonly string[], kind: 'new' | 'edit', now: Date): void {
    for (const chatId of chatIds) {
      const pending = this.db.select({ id: jobs.id }).from(jobs)
        .where(and(eq(jobs.leadId, leadId), eq(jobs.chatId, chatId), eq(jobs.status, 'pending'))).get();
      if (pending) continue; // that job renders the latest lead state anyway
      this.db.insert(jobs).values({ leadId, chatId, kind, nextAttemptAt: now, createdAt: now, updatedAt: now }).run();
    }
  }

  nextDue(now: Date): NotificationJob | null {
    const r = this.db.select().from(jobs)
      .where(and(eq(jobs.status, 'pending'), lte(jobs.nextAttemptAt, now)))
      .orderBy(asc(jobs.nextAttemptAt), asc(jobs.id)).limit(1).get();
    return r ? { id: r.id, leadId: r.leadId, chatId: r.chatId, kind: r.kind, attempts: r.attempts } : null;
  }

  markSent(jobId: number, now: Date): void {
    this.db.update(jobs).set({ status: 'sent', updatedAt: now, lastErrorCode: null }).where(eq(jobs.id, jobId)).run();
  }

  markRetry(jobId: number, attempts: number, nextAttemptAt: Date, errorCode: string): void {
    this.db.update(jobs).set({ attempts, nextAttemptAt, lastErrorCode: errorCode, updatedAt: new Date() }).where(eq(jobs.id, jobId)).run();
  }

  markFailed(jobId: number, attempts: number, errorCode: string, now: Date): void {
    this.db.update(jobs).set({ status: 'failed', attempts, lastErrorCode: errorCode, updatedAt: now }).where(eq(jobs.id, jobId)).run();
  }

  findMessageId(leadId: string, chatId: string): string | null {
    return this.db.select({ m: leadMessages.messageId }).from(leadMessages)
      .where(and(eq(leadMessages.leadId, leadId), eq(leadMessages.chatId, chatId))).get()?.m ?? null;
  }

  saveMessageId(leadId: string, chatId: string, messageId: string): void {
    this.db.insert(leadMessages).values({ leadId, chatId, messageId })
      .onConflictDoUpdate({ target: [leadMessages.leadId, leadMessages.chatId], set: { messageId } }).run();
  }
}
