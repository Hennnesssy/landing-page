import { InvalidTransitionError } from './errors.js';
import type { LeadStatus, PreferredTime } from './lead-status.js';
import type { Phone } from './value-objects/phone.js';
import type { TelegramUsername } from './value-objects/telegram-username.js';

export interface Actor {
  telegramUserId: string;
  /** Human-readable: "@username" or first name. */
  displayName: string;
}

export interface LeadProps {
  id: string;
  name: string;
  phone: Phone | null;
  telegramUsername: TelegramUsername | null;
  preferredTime: PreferredTime;
  message: string | null;
  status: LeadStatus;
  handledBy: string | null;
  mergedCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const MAX_MESSAGE = 2000;

const ALLOWED: Record<LeadStatus, LeadStatus[]> = {
  new: ['in_progress', 'done'],
  in_progress: ['done'],
  done: [],
};

export class Lead {
  private constructor(private props: LeadProps) {}

  static create(input: {
    id: string; name: string; phone: Phone | null; telegramUsername: TelegramUsername | null;
    preferredTime: PreferredTime; message: string | null; now: Date;
  }): Lead {
    return new Lead({
      ...input, status: 'new', handledBy: null, mergedCount: 0, createdAt: input.now, updatedAt: input.now,
    });
  }

  static restore(props: LeadProps): Lead { return new Lead({ ...props }); }

  get id() { return this.props.id; }
  get name() { return this.props.name; }
  get phone() { return this.props.phone; }
  get telegramUsername() { return this.props.telegramUsername; }
  get preferredTime() { return this.props.preferredTime; }
  get message() { return this.props.message; }
  get status() { return this.props.status; }
  get handledBy() { return this.props.handledBy; }
  get mergedCount() { return this.props.mergedCount; }
  get createdAt() { return this.props.createdAt; }
  get updatedAt() { return this.props.updatedAt; }
  snapshot(): LeadProps { return { ...this.props }; }

  take(actor: Actor, now: Date) { this.transition('in_progress', actor, now); }
  complete(actor: Actor, now: Date) { this.transition('done', actor, now); }

  /** A repeat request from the same contact: keep one lead, fold in the new details. */
  mergeDuplicate(input: {
    name: string; phone: Phone | null; telegramUsername: TelegramUsername | null;
    preferredTime: PreferredTime; message: string | null; now: Date;
  }) {
    const p = this.props;
    p.phone ??= input.phone;
    p.telegramUsername ??= input.telegramUsername;
    p.preferredTime = input.preferredTime;
    if (input.message && !(p.message ?? '').includes(input.message)) {
      p.message = [p.message, input.message].filter(Boolean).join('\n— — —\n').slice(0, MAX_MESSAGE);
    }
    p.mergedCount += 1;
    p.updatedAt = input.now;
  }

  private transition(to: LeadStatus, actor: Actor, now: Date) {
    if (!ALLOWED[this.props.status].includes(to)) throw new InvalidTransitionError(this.props.status, to);
    this.props.status = to;
    this.props.handledBy = actor.displayName;
    this.props.updatedAt = now;
  }
}
