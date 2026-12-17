import { z } from 'zod';

/** Deliberately loose (Telegram adds fields over time); we only read what we need. */
export const telegramUpdateDto = z.object({
  update_id: z.number(),
  callback_query: z.object({
    id: z.string(),
    from: z.object({ id: z.number(), first_name: z.string().optional(), username: z.string().optional() }),
    data: z.string().max(64).optional(),
  }).optional(),
});

export type TelegramUpdate = z.output<typeof telegramUpdateDto>;

export const CALLBACK_DATA = /^(take|done):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
