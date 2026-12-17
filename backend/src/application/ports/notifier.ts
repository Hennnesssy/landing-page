import type { Lead } from '../../domain/lead.js';

/** Implementations throw NotifierError on failure. */
export interface Notifier {
  sendLead(chatId: string, lead: Lead): Promise<{ messageId: string }>;
  editLead(chatId: string, messageId: string, lead: Lead): Promise<void>;
  /** Acknowledges a button press (shows a small toast to the admin). */
  answerCallback(callbackQueryId: string, text: string): Promise<void>;
}
