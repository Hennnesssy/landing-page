import { beforeEach, describe, expect, it } from 'vitest';
import { CaptchaError, ValidationError } from '../../src/domain/errors.js';
import { CreateLead, type CreateLeadInput } from '../../src/application/use-cases/create-lead.js';
import { FakeCaptcha, FakeClock, FakeFormTokens, FakeUow, InMemoryLeadRepository, InMemoryQueue, SeqIds, nullLogger } from '../fakes/index.js';

describe('CreateLead', () => {
  let clock: FakeClock, leads: InMemoryLeadRepository, queue: InMemoryQueue, captcha: FakeCaptcha, tokens: FakeFormTokens;
  let useCase: CreateLead;
  let input: CreateLeadInput;
  /** A token issued 5 s ago — i.e. a user who took a normal amount of time. */
  const aged = () => `tok.${clock.now().getTime() - 5000}`;

  beforeEach(() => {
    clock = new FakeClock();
    leads = new InMemoryLeadRepository();
    queue = new InMemoryQueue();
    captcha = new FakeCaptcha();
    tokens = new FakeFormTokens(clock);
    useCase = new CreateLead({
      uow: new FakeUow({ leads, queue }), captcha, formTokens: tokens, clock, ids: new SeqIds(), logger: nullLogger,
      config: { minFillSeconds: 3, maxTokenAgeSeconds: 7200, dedupWindowMinutes: 30, adminChatIds: ['111', '-222'], defaultPhoneRegion: 'US' },
    });
    input = { name: 'Alex', phone: '(202) 555-0123', preferredTime: 'evening', website: '', formToken: tokens.issue(), captchaToken: 'ok', remoteIp: '1.2.3.4' };
    clock.advance(5000); // the user took 5 seconds
  });

  it('saves a new lead with status "new" and enqueues one job per admin chat', async () => {
    const { id } = await useCase.execute(input);
    const lead = leads.findById(id)!;
    expect(lead.status).toBe('new');
    expect(lead.phone?.value).toBe('+12025550123');
    expect(queue.jobs.map((j) => [j.chatId, j.kind])).toEqual([['111', 'new'], ['-222', 'new']]);
    expect(captcha.calls).toEqual([{ token: 'ok', ip: '1.2.3.4' }]);
  });

  it('pretends to succeed on a filled honeypot but stores and sends nothing', async () => {
    const r = await useCase.execute({ ...input, website: 'http://spam.example' });
    expect(r.id).toBeTruthy();
    expect(leads.items.size).toBe(0);
    expect(queue.jobs).toHaveLength(0);
    expect(captcha.calls).toHaveLength(0);
  });

  it('rejects a form submitted faster than the minimum fill time', async () => {
    const fresh = tokens.issue();
    clock.advance(1000);
    await expect(useCase.execute({ ...input, formToken: fresh })).rejects.toBeInstanceOf(ValidationError);
    expect(leads.items.size).toBe(0);
  });

  it('rejects an expired or forged form token', async () => {
    await expect(useCase.execute({ ...input, formToken: 'forged' })).rejects.toBeInstanceOf(ValidationError);
    clock.advance(3 * 3600_000);
    await expect(useCase.execute(input)).rejects.toBeInstanceOf(ValidationError);
  });

  it('rejects when captcha fails', async () => {
    captcha.result = false;
    await expect(useCase.execute(input)).rejects.toBeInstanceOf(CaptchaError);
    expect(leads.items.size).toBe(0);
  });

  it('requires a phone or a Telegram username', async () => {
    await expect(useCase.execute({ ...input, phone: undefined })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('reports an invalid phone as a field error', async () => {
    await expect(useCase.execute({ ...input, phone: '123' })).rejects.toMatchObject({ fields: { phone: expect.any(String) } });
  });

  it('accepts a Telegram username only, normalizing it', async () => {
    const { id } = await useCase.execute({ ...input, phone: undefined, telegram: '@Neon_User' });
    expect(leads.findById(id)!.telegramUsername?.value).toBe('neon_user');
  });

  describe('deduplication', () => {
    it('merges a repeat request from the same phone into the existing lead without a new notification', async () => {
      const first = await useCase.execute({ ...input, message: 'first' });
      queue.jobs.forEach((j) => { j.status = 'sent'; });
      clock.advance(10 * 60_000);
      const second = await useCase.execute({ ...input, formToken: aged(), message: 'second', phone: '+1 202 555 0123' });
      clock.advance(0);

      expect(second.id).toBe(first.id);
      expect(leads.items.size).toBe(1);
      const lead = leads.findById(first.id)!;
      expect(lead.mergedCount).toBe(1);
      expect(lead.message).toContain('first');
      expect(lead.message).toContain('second');
      // only "edit" refresh jobs were added, no new "new" jobs
      expect(queue.jobs.filter((j) => j.kind === 'new')).toHaveLength(2);
      expect(queue.jobs.filter((j) => j.kind === 'edit' && j.status === 'pending')).toHaveLength(2);
    });

    it('matches on Telegram username as well', async () => {
      const a = await useCase.execute({ ...input, phone: undefined, telegram: '@neon_user' });
      const b = await useCase.execute({ ...input, phone: undefined, telegram: 'NEON_user', formToken: aged() });
      expect(b.id).toBe(a.id);
    });

    it('creates a new lead once the dedup window has passed', async () => {
      const a = await useCase.execute(input);
      clock.advance(31 * 60_000);
      const b = await useCase.execute({ ...input, formToken: aged() });
      expect(b.id).not.toBe(a.id);
    });

    it('creates a new lead if the previous one is already done', async () => {
      const a = await useCase.execute(input);
      const lead = leads.findById(a.id)!;
      lead.complete({ telegramUserId: '1', displayName: 'x' }, clock.now());
      leads.save(lead);
      const b = await useCase.execute({ ...input, formToken: aged() });
      expect(b.id).not.toBe(a.id);
    });
  });
});
