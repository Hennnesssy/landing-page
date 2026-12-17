import { sql } from 'drizzle-orm';
import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const leads = sqliteTable('leads', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  phone: text('phone'),
  telegramUsername: text('telegram_username'),
  preferredTime: text('preferred_time').notNull(),
  message: text('message'),
  status: text('status', { enum: ['new', 'in_progress', 'done'] }).notNull().default('new'),
  handledBy: text('handled_by'),
  mergedCount: integer('merged_count').notNull().default(0),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
}, (t) => [
  index('leads_phone_idx').on(t.phone),
  index('leads_tg_idx').on(t.telegramUsername),
  index('leads_created_idx').on(t.createdAt),
]);

export const notificationJobs = sqliteTable('notification_jobs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  leadId: text('lead_id').notNull().references(() => leads.id, { onDelete: 'cascade' }),
  chatId: text('chat_id').notNull(),
  kind: text('kind', { enum: ['new', 'edit'] }).notNull(),
  status: text('status', { enum: ['pending', 'sent', 'failed'] }).notNull().default('pending'),
  attempts: integer('attempts').notNull().default(0),
  nextAttemptAt: integer('next_attempt_at', { mode: 'timestamp_ms' }).notNull(),
  lastErrorCode: text('last_error_code'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().default(sql`(unixepoch() * 1000)`),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull().default(sql`(unixepoch() * 1000)`),
}, (t) => [
  index('jobs_due_idx').on(t.status, t.nextAttemptAt),
  index('jobs_lead_idx').on(t.leadId),
]);

export const leadMessages = sqliteTable('lead_messages', {
  leadId: text('lead_id').notNull().references(() => leads.id, { onDelete: 'cascade' }),
  chatId: text('chat_id').notNull(),
  messageId: text('message_id').notNull(),
}, (t) => [primaryKey({ columns: [t.leadId, t.chatId] })]);
