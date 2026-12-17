import { AppError } from '../../domain/errors.js';
import { sanitizeLine } from '../../domain/text.js';
import type { Logger } from '../../application/ports/misc.js';
import type { Notifier } from '../../application/ports/notifier.js';
import type { UpdateLeadStatus } from '../../application/use-cases/update-lead-status.js';
import { CALLBACK_DATA, telegramUpdateDto } from '../http/dto/telegram-update.dto.js';

/** Turns a Telegram update (webhook or polling) into UpdateLeadStatus calls. Never throws. */
export class TelegramUpdateHandler {
  constructor(private readonly deps: { updateLeadStatus: UpdateLeadStatus; notifier: Notifier; logger: Logger }) {}

  async handle(raw: unknown): Promise<void> {
    const { updateLeadStatus, notifier, logger } = this.deps;
    const parsed = telegramUpdateDto.safeParse(raw);
    const cb = parsed.success ? parsed.data.callback_query : undefined;
    if (!cb?.data) return;

    const match = CALLBACK_DATA.exec(cb.data);
    if (!match) return;

    const actor = {
      telegramUserId: String(cb.from.id),
      displayName: sanitizeLine(cb.from.username ? `@${cb.from.username}` : (cb.from.first_name ?? 'admin')).slice(0, 64) || 'admin',
    };

    let reply: string;
    try {
      updateLeadStatus.execute({ leadId: match[2]!, action: match[1] as 'take' | 'done', actor });
      reply = match[1] === 'take' ? 'You took this request ✅' : 'Marked as done ✅';
    } catch (e) {
      if (e instanceof AppError) reply = `⚠️ ${e.publicMessage}`;
      else {
        logger.error({ err: e instanceof Error ? e.message : 'unknown' }, 'callback handling failed');
        reply = '⚠️ Something went wrong, try again.';
      }
    }

    try {
      await notifier.answerCallback(cb.id, reply);
    } catch {
      logger.warn({}, 'answerCallbackQuery failed'); // toast only; the status change already happened
    }
  }
}
