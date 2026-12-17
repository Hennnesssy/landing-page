import type { Lead } from '../../domain/lead.js';
import type { Phone } from '../../domain/value-objects/phone.js';
import type { TelegramUsername } from '../../domain/value-objects/telegram-username.js';

/**
 * Persistence is synchronous on purpose: the SQLite driver is synchronous, and sync ports
 * let a UnitOfWork wrap several operations in one transaction with no interleaving.
 */
export interface LeadRepository {
  save(lead: Lead): void;
  findById(id: string): Lead | null;
  /** Latest not-yet-done lead created/updated since `since` with the same phone OR username. */
  findRecentOpenByContact(contact: { phone: Phone | null; telegramUsername: TelegramUsername | null }, since: Date): Lead | null;
  /** Deletes leads created before `cutoff` (and their notification jobs). Returns the count. */
  deleteOlderThan(cutoff: Date): number;
}
