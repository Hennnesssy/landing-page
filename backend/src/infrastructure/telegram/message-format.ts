import type { Lead } from '../../domain/lead.js';
import { sanitizeLine, stripControlChars } from '../../domain/text.js';

export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** Untrusted user text -> safe for Telegram HTML parse mode. */
const safeLine = (s: string, max: number) => escapeHtml(clip(sanitizeLine(s), max));
const safeBlock = (s: string, max: number) => escapeHtml(clip(stripControlChars(s).trim(), max));

const TIME_LABEL: Record<string, string> = {
  any: 'Any time', morning: 'Morning (8–12)', afternoon: 'Afternoon (12–17)', evening: 'Evening (17–22)',
};

export interface RenderedMessage {
  text: string;
  replyMarkup: { inline_keyboard: { text: string; callback_data: string }[][] };
}

export function renderLead(lead: Lead): RenderedMessage {
  const icon = { new: '🆕', in_progress: '🛠', done: '✅' }[lead.status];
  const title = { new: 'New request', in_progress: 'In progress', done: 'Done' }[lead.status];

  const lines = [`${icon} <b>${title}</b>`, '', `<b>Name:</b> ${safeLine(lead.name, 100)}`];
  if (lead.phone) lines.push(`<b>Phone:</b> <code>${escapeHtml(lead.phone.value)}</code>`);
  if (lead.telegramUsername) lines.push(`<b>Telegram:</b> ${escapeHtml(lead.telegramUsername.handle)}`);
  lines.push(`<b>Preferred time:</b> ${TIME_LABEL[lead.preferredTime] ?? 'Any time'}`);
  if (lead.message) lines.push('', `<b>Message:</b>\n${safeBlock(lead.message, 1500)}`);
  if (lead.mergedCount > 0) lines.push('', `<i>Repeat requests merged: ${lead.mergedCount}</i>`);
  if (lead.handledBy) {
    const verb = lead.status === 'done' ? 'Done by' : 'Taken by';
    lines.push('', `${lead.status === 'done' ? '✅' : '👤'} <b>${verb}</b> ${safeLine(lead.handledBy, 64)}`);
  }

  const keyboard: { text: string; callback_data: string }[] = [];
  if (lead.status === 'new') keyboard.push({ text: '🙋 Take', callback_data: `take:${lead.id}` });
  if (lead.status !== 'done') keyboard.push({ text: '✅ Done', callback_data: `done:${lead.id}` });

  return { text: lines.join('\n').slice(0, 4096), replyMarkup: { inline_keyboard: keyboard.length ? [keyboard] : [] } };
}
