import { describe, expect, it } from 'vitest';
import { Lead } from '../../src/domain/lead.js';
import { Phone } from '../../src/domain/value-objects/phone.js';
import { escapeHtml, renderLead } from '../../src/infrastructure/telegram/message-format.js';

const mk = (over: Partial<{ name: string; message: string | null }> = {}) =>
  Lead.create({ id: '11111111-1111-4111-8111-111111111111', name: over.name ?? 'Alex', phone: Phone.create('+12025550123'), telegramUsername: null, preferredTime: 'evening', message: over.message ?? null, now: new Date() });

describe('Telegram message rendering', () => {
  it('escapes HTML special characters', () => {
    expect(escapeHtml(`<a href="x">&</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
  });

  it('neutralizes link and formatting injection in user text', () => {
    const { text } = renderLead(mk({ name: '<a href="https://evil.example">click</a>', message: '<b>bold</b> <tg-spoiler>x</tg-spoiler>' }));
    expect(text).not.toContain('<a href');
    expect(text).not.toContain('<tg-spoiler>');
    expect(text).toContain('&lt;a href=&quot;https://evil.example&quot;&gt;click&lt;/a&gt;');
    // the only tags present are our own
    const tags = [...text.matchAll(/<\/?([a-z-]+)/g)].map((m) => m[1]);
    expect(new Set(tags)).toEqual(new Set(['b', 'code']));
  });

  it('strips control characters and truncates huge messages', () => {
    const { text } = renderLead(mk({ name: 'Al\u0000ex‮', message: 'x'.repeat(10_000) }));
    expect(text).toContain('Alex');
    expect(text).not.toMatch(/[\u0000‮]/);
    expect(text.length).toBeLessThanOrEqual(4096);
  });

  it('shows Take/Done for new, only Done for in-progress, none for done', () => {
    const l = mk();
    expect(renderLead(l).replyMarkup.inline_keyboard[0]!.map((b) => b.callback_data)).toEqual([`take:${l.id}`, `done:${l.id}`]);
    l.take({ telegramUserId: '1', displayName: '@boss' }, new Date());
    const r = renderLead(l);
    expect(r.replyMarkup.inline_keyboard[0]!.map((b) => b.callback_data)).toEqual([`done:${l.id}`]);
    expect(r.text).toContain('Taken by</b> @boss');
    l.complete({ telegramUserId: '1', displayName: '@boss' }, new Date());
    const d = renderLead(l);
    expect(d.replyMarkup.inline_keyboard).toEqual([]);
    expect(d.text).toContain('Done by</b> @boss');
  });
});
