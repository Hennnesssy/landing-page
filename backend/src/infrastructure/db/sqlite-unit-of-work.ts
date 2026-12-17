import type { Repositories, UnitOfWork } from '../../application/ports/unit-of-work.js';
import type { Db } from './client.js';
import { SqliteLeadRepository } from './sqlite-lead-repository.js';
import { SqliteNotificationQueue } from './sqlite-notification-queue.js';

export class SqliteUnitOfWork implements UnitOfWork {
  constructor(private readonly db: Db) {}

  run<T>(work: (repos: Repositories) => T): T {
    return this.db.transaction((tx) => work({ leads: new SqliteLeadRepository(tx), queue: new SqliteNotificationQueue(tx) }));
  }
}
