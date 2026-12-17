import { describe, expect, it } from 'vitest';
import { InvalidTransitionError, ValidationError } from '../../src/domain/errors.js';
import { Lead } from '../../src/domain/lead.js';
import { sanitizeLine, stripControlChars } from '../../src/domain/text.js';
import { Phone } from '../../src/domain/value-objects/phone.js';
import { TelegramUsername } from '../../src/domain/value-objects/telegram-username.js';

describe('Phone', () => {
  it.each([
    ['+1 (202) 555-0123', 'US', '+12025550123'],
    ['202 555 0123', 'US', '+12025550123'],
    ['+44 20 7946 0958', 'US', '+442079460958'],
    ['8 (916) 123-45-67', 'RU', '+79161234567'],
  ])('normalizes %s (%s) to E.164', (raw, region, expected) => {
    expect(Phone.create(raw, region).value).toBe(expected);
  });

  it.each(['', 'abc', '123', '+1 555'])('rejects %j', (raw) => {
    expect(() => Phone.create(raw)).toThrow(ValidationError);
  });

  it('masks the middle digits for logging', () => {
    expect(Phone.create('+12025550123').masked()).toBe('+120***0123');
    expect(Phone.create('+12025550123').masked()).not.toContain('5550');
  });
});

describe('TelegramUsername', () => {
  it('lowercases and strips @', () => {
    const u = TelegramUsername.create('  @Neon_User ');
    expect(u.value).toBe('neon_user');
    expect(u.handle).toBe('@neon_user');
  });
  it.each(['', '@abc', '1abcde', 'has space', 'a'.repeat(33), '@bad-name', 'https://t.me/x'])('rejects %j', (raw) => {
    expect(() => TelegramUsername.create(raw)).toThrow(ValidationError);
  });
});

describe('Lead status machine', () => {
  const actor = { telegramUserId: '1', displayName: '@a' };
  const mk = () => Lead.create({ id: 'x', name: 'A', phone: Phone.create('+12025550123'), telegramUsername: null, preferredTime: 'any', message: null, now: new Date() });

  it('new -> in_progress -> done', () => {
    const l = mk(); l.take(actor, new Date()); l.complete(actor, new Date());
    expect(l.status).toBe('done');
  });
  it('cannot go backwards or repeat', () => {
    const l = mk(); l.complete(actor, new Date());
    expect(() => l.take(actor, new Date())).toThrow(InvalidTransitionError);
    expect(() => l.complete(actor, new Date())).toThrow(InvalidTransitionError);
  });
});

describe('text sanitizing', () => {
  it('strips control, zero-width and bidi characters but keeps newlines', () => {
    expect(stripControlChars('a\u0000b​c‮d\ne\tf')).toBe('abcd\ne\tf');
  });
  it('collapses whitespace on single-line fields', () => {
    expect(sanitizeLine('  A \n\n  B\t C ')).toBe('A B C');
  });
});
