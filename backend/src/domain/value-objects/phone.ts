import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';
import { ValidationError } from '../errors.js';

/** Phone number normalized to E.164 (e.g. +15550100100). */
export class Phone {
  private constructor(public readonly value: string) {}

  static create(raw: string, defaultRegion = 'US'): Phone {
    const parsed = parsePhoneNumberFromString(raw, defaultRegion as CountryCode);
    if (!parsed || !parsed.isValid()) throw new ValidationError('Invalid phone number', { phone: 'Enter a valid phone number.' });
    return new Phone(parsed.number);
  }

  /** +1555***0100 — safe for logs. */
  masked(): string {
    const v = this.value;
    return v.length <= 7 ? '***' : `${v.slice(0, 4)}***${v.slice(-4)}`;
  }

  equals(other: Phone) { return other.value === this.value; }
  toString() { return this.value; }
}
