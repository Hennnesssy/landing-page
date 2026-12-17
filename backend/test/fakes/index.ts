import { Lead } from '../../src/domain/lead.js';
import { NotifierError } from '../../src/domain/errors.js';
import type { Phone } from '../../src/domain/value-objects/phone.js';
import type { TelegramUsername } from '../../src/domain/value-objects/telegram-username.js';
import type { CaptchaVerifier } from '../../src/application/ports/captcha-verifier.js';
import type { FormTokenService } from '../../src/application/ports/form-token.js';
import type { LeadRepository } from '../../src/application/ports/lead-repository.js';
import type { Clock, IdGenerator, Logger } from '../../src/application/ports/misc.js';
import type { NotificationJob, NotificationQueue } from '../../src/application/ports/notification-queue.js';
import type { Notifier } from '../../src/application/ports/notifier.js';
import type { Repositories, UnitOfWork } from '../../src/application/ports/unit-of-work.js';

export class FakeClock implements Clock {
  constructor(public current = new Date('2026-01-01T12:00:00Z')) {}
  now() { return new Date(this.current); }
  advance(ms: number) { this.current = new Date(this.current.getTime() + ms); }
}

export class SeqIds implements IdGenerator {
  private n = 0;
  next() { return `00000000-0000-4000-8000-${String(++this.n).padStart(12, '0')}`; }
}

export const nullLogger: Logger = { info() {}, warn() {}, error() {} };

export class InMemoryLeadRepository implements LeadRepository {
  readonly items = new Map<string, Lead>();
  save(lead: Lead) { this.items.set(lead.id, Lead.restore(lead.snapshot())); }
  findById(id: string) { const l = this.items.get(id); return l ? Lead.restore(l.snapshot()) : null; }
  findRecentOpenByContact(c: { phone: Phone | null; telegramUsername: TelegramUsername | null }, since: Date) {
    for (const l of this.items.values()) {
      const same = (c.phone && l.phone?.equals(c.phone)) || (c.telegramUsername && l.telegramUsername?.equals(c.telegramUsername));
      if (same && l.status !== 'done' && l.createdAt >= since) return Lead.restore(l.snapshot());
    }
    return null;
  }
  deleteOlderThan(cutoff: Date) {
    let n = 0;
    for (const [id, l] of this.items) if (l.createdAt < cutoff) { this.items.delete(id); n++; }
    return n;
  }
}

interface FakeJob extends NotificationJob { status: 'pending' | 'sent' | 'failed'; nextAttemptAt: Date; lastErrorCode?: string }

export class InMemoryQueue implements NotificationQueue {
  readonly jobs: FakeJob[] = [];
  readonly messages = new Map<string, string>();
  private seq = 0;

  enqueue(leadId: string, chatIds: readonly string[], kind: 'new' | 'edit', now: Date) {
    for (const chatId of chatIds) {
      if (this.jobs.some((j) => j.leadId === leadId && j.chatId === chatId && j.status === 'pending')) continue;
      this.jobs.push({ id: ++this.seq, leadId, chatId, kind, attempts: 0, status: 'pending', nextAttemptAt: now });
    }
  }
  nextDue(now: Date) { return this.jobs.find((j) => j.status === 'pending' && j.nextAttemptAt <= now) ?? null; }
  private get(id: number) { return this.jobs.find((j) => j.id === id)!; }
  markSent(id: number) { this.get(id).status = 'sent'; }
  markRetry(id: number, attempts: number, next: Date, code: string) { Object.assign(this.get(id), { attempts, nextAttemptAt: next, lastErrorCode: code }); }
  markFailed(id: number, attempts: number, code: string) { Object.assign(this.get(id), { status: 'failed', attempts, lastErrorCode: code }); }
  findMessageId(leadId: string, chatId: string) { return this.messages.get(`${leadId}|${chatId}`) ?? null; }
  saveMessageId(leadId: string, chatId: string, messageId: string) { this.messages.set(`${leadId}|${chatId}`, messageId); }
}

export class FakeUow implements UnitOfWork {
  constructor(public repos: Repositories) {}
  run<T>(work: (r: Repositories) => T): T { return work(this.repos); }
}

export class FakeCaptcha implements CaptchaVerifier {
  result = true;
  calls: { token: string | undefined; ip: string }[] = [];
  async verify(token: string | undefined, ip: string) { this.calls.push({ token, ip }); return this.result; }
}

export class FakeFormTokens implements FormTokenService {
  constructor(private clock: Clock) {}
  issue() { return `tok.${this.clock.now().getTime()}`; }
  verify(token: string) {
    const m = /^tok\.(\d+)$/.exec(token);
    return m ? { issuedAt: new Date(Number(m[1])) } : null;
  }
}

export class FakeNotifier implements Notifier {
  sent: { chatId: string; leadId: string; status: string }[] = [];
  edited: { chatId: string; messageId: string; status: string }[] = [];
  answers: { id: string; text: string }[] = [];
  /** Errors to throw on the next calls (consumed in order). */
  failures: NotifierError[] = [];
  private n = 100;

  async sendLead(chatId: string, lead: Lead) {
    const f = this.failures.shift(); if (f) throw f;
    this.sent.push({ chatId, leadId: lead.id, status: lead.status });
    return { messageId: String(++this.n) };
  }
  async editLead(chatId: string, messageId: string, lead: Lead) {
    const f = this.failures.shift(); if (f) throw f;
    this.edited.push({ chatId, messageId, status: lead.status });
  }
  async answerCallback(id: string, text: string) { this.answers.push({ id, text }); }
}
