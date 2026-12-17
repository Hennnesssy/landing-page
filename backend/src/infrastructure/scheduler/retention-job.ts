import type { Logger } from '../../application/ports/misc.js';
import type { PurgeOldLeads } from '../../application/use-cases/purge-old-leads.js';

/** Runs the purge once now and then every `everyMs`. Returns a stop function. */
export function startRetentionJob(purge: PurgeOldLeads, logger: Logger, everyMs = 3_600_000): () => void {
  const tick = () => {
    try { purge.execute(); } catch { logger.error({}, 'retention purge failed'); }
  };
  tick();
  const t = setInterval(tick, everyMs);
  t.unref();
  return () => clearInterval(t);
}
