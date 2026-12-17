import { z } from 'zod';
import { PREFERRED_TIMES } from '../../../domain/lead-status.js';
import { sanitizeLine, stripControlChars } from '../../../domain/text.js';

const optionalLine = (rawMax: number) =>
  z.string().max(rawMax, 'Too long').optional().transform((v) => (v ? sanitizeLine(v) || undefined : undefined));

/** Strict: unknown keys are rejected. Text is sanitized here, before it reaches the use case. */
export const createLeadDto = z.strictObject({
  name: z.string().max(200, 'Name is too long').transform(sanitizeLine)
    .pipe(z.string().min(2, 'Please enter your name (at least 2 characters).').max(60, 'Name is too long (max 60 characters).')),
  phone: optionalLine(40),
  telegram: optionalLine(40),
  preferredTime: z.enum(PREFERRED_TIMES, 'Invalid contact time').default('any'),
  message: z.string().max(1000, 'Message is too long (max 1000 characters).').optional()
    .transform((v) => (v ? stripControlChars(v).trim() || undefined : undefined)),
  consent: z.literal(true, 'Please confirm your consent to continue.'),
  website: z.string().default(''),
  formToken: z.string().min(1).max(200),
  captchaToken: z.string().max(2048).optional(),
});

export type CreateLeadDto = z.output<typeof createLeadDto>;
