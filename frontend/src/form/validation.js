// Mirrors the server-side rules (the server is still the source of truth).
const TG_RE = /^@?[A-Za-z][A-Za-z0-9_]{4,31}$/;
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export const clean = (s) => String(s ?? '').normalize('NFC').replace(CONTROL_RE, '').trim();

export function validate(values) {
  const errors = {};
  const name = clean(values.name);
  const phone = clean(values.phone);
  const telegram = clean(values.telegram);
  const message = String(values.message ?? '').replace(CONTROL_RE, '').trim();

  if (name.length < 2) errors.name = 'Please enter your name (at least 2 characters).';
  else if (name.length > 60) errors.name = 'Name is too long (max 60 characters).';

  if (!phone && !telegram) {
    const msg = 'Enter a phone number or a Telegram username.';
    errors.phone = msg;
    errors.telegram = msg;
  }
  if (phone) {
    const digits = phone.replace(/\D/g, '');
    if (!/^[+\d\s().-]+$/.test(phone) || digits.length < 7 || digits.length > 15) {
      errors.phone = 'Enter a valid phone number, e.g. +1 202 555 0123.';
    }
  }
  if (telegram && !TG_RE.test(telegram)) {
    errors.telegram = 'Telegram username: 5–32 letters, digits or underscores.';
  }
  if (message.length > 1000) errors.message = 'Message is too long (max 1000 characters).';
  if (!values.consent) errors.consent = 'Please confirm your consent to continue.';

  return errors;
}
