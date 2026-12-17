// Control chars (except \t and \n), DEL, zero-width and bidi-override characters.
const UNSAFE = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;

/** NFC-normalizes and removes invisible/control characters. Keeps \n and \t. */
export function stripControlChars(input: string): string {
  return input.normalize('NFC').replace(/\r\n?/g, '\n').replace(UNSAFE, '');
}

/** Single-line variant: also collapses all whitespace. */
export function sanitizeLine(input: string): string {
  return stripControlChars(input).replace(/\s+/g, ' ').trim();
}
