import { ValidationError } from '../errors.js';

const RE = /^@?([A-Za-z][A-Za-z0-9_]{4,31})$/;

/** Telegram username stored lowercase, without the leading "@". */
export class TelegramUsername {
  private constructor(public readonly value: string) {}

  static create(raw: string): TelegramUsername {
    const m = RE.exec(raw.trim());
    if (!m) throw new ValidationError('Invalid Telegram username', { telegram: 'Telegram username: 5–32 letters, digits or underscores.' });
    return new TelegramUsername(m[1]!.toLowerCase());
  }

  /** Display form, e.g. "@neon_user". */
  get handle() { return `@${this.value}`; }
  equals(other: TelegramUsername) { return other.value === this.value; }
  toString() { return this.value; }
}
