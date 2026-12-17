import type { LeadRepository } from '../ports/lead-repository.js';
import type { Clock, Logger } from '../ports/misc.js';

export class PurgeOldLeads {
  constructor(private readonly deps: { leads: LeadRepository; clock: Clock; logger: Logger; retentionDays: number }) {}

  execute(): number {
    const cutoff = new Date(this.deps.clock.now().getTime() - this.deps.retentionDays * 86_400_000);
    const deleted = this.deps.leads.deleteOlderThan(cutoff);
    if (deleted > 0) this.deps.logger.info({ deleted, retentionDays: this.deps.retentionDays }, 'expired leads purged');
    return deleted;
  }
}
