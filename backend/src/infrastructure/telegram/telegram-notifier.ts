import type { Lead } from '../../domain/lead.js';
import type { Notifier } from '../../application/ports/notifier.js';
import { renderLead } from './message-format.js';
import type { TelegramApi } from './telegram-api.js';

export class TelegramNotifier implements Notifier {
  constructor(private readonly api: TelegramApi) {}

  async sendLead(chatId: string, lead: Lead): Promise<{ messageId: string }> {
    const { text, replyMarkup } = renderLead(lead);
    const r = await this.api.call<{ message_id: number }>(
      'sendMessage',
      { chat_id: chatId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, reply_markup: replyMarkup },
      { chatId },
    );
    return { messageId: String(r.message_id) };
  }

  async editLead(chatId: string, messageId: string, lead: Lead): Promise<void> {
    const { text, replyMarkup } = renderLead(lead);
    await this.api.call(
      'editMessageText',
      { chat_id: chatId, message_id: Number(messageId), text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, reply_markup: replyMarkup },
      { chatId },
    );
  }

  async answerCallback(callbackQueryId: string, text: string): Promise<void> {
    await this.api.call('answerCallbackQuery', { callback_query_id: callbackQueryId, text: text.slice(0, 200) });
  }
}
