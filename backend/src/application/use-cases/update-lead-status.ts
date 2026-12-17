import type { Actor, Lead } from '../../domain/lead.js';
import { ForbiddenError, NotFoundError } from '../../domain/errors.js';
import type { Clock, Logger } from '../ports/misc.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';

export type StatusAction = 'take' | 'done';

export class UpdateLeadStatus {
  constructor(
    private readonly deps: {
      uow: UnitOfWork;
      clock: Clock;
      logger: Logger;
      adminUserIds: readonly string[];
      adminChatIds: readonly string[];
    },
  ) {}

  /** Throws ForbiddenError, NotFoundError or InvalidTransitionError. */
  execute(input: { leadId: string; action: StatusAction; actor: Actor }): Lead {
    const { uow, clock, adminUserIds, adminChatIds, logger } = this.deps;

    if (!adminUserIds.includes(input.actor.telegramUserId)) {
      logger.warn({ actorId: input.actor.telegramUserId }, 'status change by non-admin rejected');
      throw new ForbiddenError('You are not allowed to do this.');
    }

    return uow.run(({ leads, queue }) => {
      const lead = leads.findById(input.leadId);
      if (!lead) throw new NotFoundError('Lead not found (it may have been deleted).');

      const now = clock.now();
      if (input.action === 'take') lead.take(input.actor, now);
      else lead.complete(input.actor, now);

      leads.save(lead);
      queue.enqueue(lead.id, adminChatIds, 'edit', now);
      return lead;
    });
  }
}
