import type { LeadRepository } from './lead-repository.js';
import type { NotificationQueue } from './notification-queue.js';

export interface Repositories {
  leads: LeadRepository;
  queue: NotificationQueue;
}

/** Runs `work` atomically: all changes commit together or none do. */
export interface UnitOfWork {
  run<T>(work: (repos: Repositories) => T): T;
}
