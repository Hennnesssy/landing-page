import { randomUUID } from 'node:crypto';
import { Lead } from '../../domain/lead.js';
import type { PreferredTime } from '../../domain/lead-status.js';
import { CaptchaError, ValidationError } from '../../domain/errors.js';
import { Phone } from '../../domain/value-objects/phone.js';
import { TelegramUsername } from '../../domain/value-objects/telegram-username.js';
import type { CaptchaVerifier } from '../ports/captcha-verifier.js';
import type { FormTokenService } from '../ports/form-token.js';
import type { Clock, IdGenerator, Logger } from '../ports/misc.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';

export interface CreateLeadInput {
  name: string;
  phone?: string | undefined;
  telegram?: string | undefined;
  preferredTime: PreferredTime;
  message?: string | undefined;
  /** Honeypot — real users never fill it. */
  website: string;
  formToken: string;
  captchaToken?: string | undefined;
  remoteIp: string;
}

export interface CreateLeadConfig {
  minFillSeconds: number;
  maxTokenAgeSeconds: number;
  dedupWindowMinutes: number;
  adminChatIds: readonly string[];
  defaultPhoneRegion: string;
}

export class CreateLead {
  constructor(
    private readonly deps: {
      uow: UnitOfWork;
      captcha: CaptchaVerifier;
      formTokens: FormTokenService;
      clock: Clock;
      ids: IdGenerator;
      logger: Logger;
      config: CreateLeadConfig;
    },
  ) {}

  async execute(input: CreateLeadInput): Promise<{ id: string }> {
    const { config, clock, logger } = this.deps;

    // 1. Honeypot: pretend success so bots learn nothing.
    if (input.website.trim() !== '') {
      logger.warn({ reason: 'honeypot' }, 'lead rejected silently');
      return { id: randomUUID() };
    }

    // 2. Form token: signed, not too fast, not stale.
    const token = this.deps.formTokens.verify(input.formToken);
    if (!token) throw new ValidationError('The form has expired. Please reload the page and try again.');
    const ageSec = (clock.now().getTime() - token.issuedAt.getTime()) / 1000;
    if (ageSec < config.minFillSeconds) throw new ValidationError('Please take a moment to fill in the form, then try again.');
    if (ageSec > config.maxTokenAgeSeconds) throw new ValidationError('The form has expired. Please reload the page and try again.');

    // 3. Captcha (before any expensive work).
    if (!(await this.deps.captcha.verify(input.captchaToken, input.remoteIp))) throw new CaptchaError();

    // 4. Value objects.
    const phone = input.phone ? Phone.create(input.phone, config.defaultPhoneRegion) : null;
    const telegramUsername = input.telegram ? TelegramUsername.create(input.telegram) : null;
    if (!phone && !telegramUsername) {
      const msg = 'Enter a phone number or a Telegram username.';
      throw new ValidationError(msg, { phone: msg, telegram: msg });
    }

    const now = clock.now();
    const message = input.message?.trim() || null;

    // 5. Save (or merge) and enqueue in one transaction. Telegram is never called here.
    const id = this.deps.uow.run(({ leads, queue }) => {
      const since = new Date(now.getTime() - config.dedupWindowMinutes * 60_000);
      const existing = leads.findRecentOpenByContact({ phone, telegramUsername }, since);

      if (existing) {
        existing.mergeDuplicate({ name: input.name, phone, telegramUsername, preferredTime: input.preferredTime, message, now });
        leads.save(existing);
        queue.enqueue(existing.id, config.adminChatIds, 'edit', now); // refresh the existing message; no new one
        return existing.id;
      }

      const lead = Lead.create({
        id: this.deps.ids.next(), name: input.name, phone, telegramUsername,
        preferredTime: input.preferredTime, message, now,
      });
      leads.save(lead);
      queue.enqueue(lead.id, config.adminChatIds, 'new', now);
      return lead.id;
    });

    logger.info({ leadId: id, phone: phone?.masked() }, 'lead accepted');
    return { id };
  }
}
