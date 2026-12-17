import { and, eq, gte, lt, ne, or } from 'drizzle-orm';
import { Lead } from '../../domain/lead.js';
import type { PreferredTime } from '../../domain/lead-status.js';
import type { LeadRepository } from '../../application/ports/lead-repository.js';
import { Phone } from '../../domain/value-objects/phone.js';
import { TelegramUsername } from '../../domain/value-objects/telegram-username.js';
import type { DbOrTx } from './client.js';
import { leads } from './schema.js';

type Row = typeof leads.$inferSelect;

const toLead = (r: Row): Lead =>
  Lead.restore({
    id: r.id,
    name: r.name,
    phone: r.phone ? Phone.create(r.phone) : null,
    telegramUsername: r.telegramUsername ? TelegramUsername.create(r.telegramUsername) : null,
    preferredTime: r.preferredTime as PreferredTime,
    message: r.message,
    status: r.status,
    handledBy: r.handledBy,
    mergedCount: r.mergedCount,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  });

export class SqliteLeadRepository implements LeadRepository {
  constructor(private readonly db: DbOrTx) {}

  save(lead: Lead): void {
    const s = lead.snapshot();
    const values = {
      id: s.id, name: s.name, phone: s.phone?.value ?? null, telegramUsername: s.telegramUsername?.value ?? null,
      preferredTime: s.preferredTime, message: s.message, status: s.status, handledBy: s.handledBy,
      mergedCount: s.mergedCount, createdAt: s.createdAt, updatedAt: s.updatedAt,
    };
    this.db.insert(leads).values(values).onConflictDoUpdate({ target: leads.id, set: values }).run();
  }

  findById(id: string): Lead | null {
    const row = this.db.select().from(leads).where(eq(leads.id, id)).get();
    return row ? toLead(row) : null;
  }

  findRecentOpenByContact(contact: { phone: Phone | null; telegramUsername: TelegramUsername | null }, since: Date): Lead | null {
    const matches = [
      contact.phone ? eq(leads.phone, contact.phone.value) : undefined,
      contact.telegramUsername ? eq(leads.telegramUsername, contact.telegramUsername.value) : undefined,
    ].filter((x) => x !== undefined);
    if (matches.length === 0) return null;

    const row = this.db.select().from(leads)
      .where(and(or(...matches), ne(leads.status, 'done'), gte(leads.createdAt, since)))
      .orderBy(leads.createdAt)
      .limit(1)
      .get();
    return row ? toLead(row) : null;
  }

  deleteOlderThan(cutoff: Date): number {
    return this.db.delete(leads).where(lt(leads.createdAt, cutoff)).run().changes;
  }
}
