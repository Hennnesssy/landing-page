import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FormTokenService } from '../../application/ports/form-token.js';
import type { Clock } from '../../application/ports/misc.js';

const b64 = (b: Buffer) => b.toString('base64url');

export class HmacFormTokenService implements FormTokenService {
  constructor(private readonly secret: string, private readonly clock: Clock) {}

  issue(): string {
    const payload = b64(Buffer.from(String(this.clock.now().getTime())));
    return `${payload}.${this.sign(payload)}`;
  }

  verify(token: string): { issuedAt: Date } | null {
    if (typeof token !== 'string' || token.length > 200) return null;
    const [payload, sig, extra] = token.split('.');
    if (!payload || !sig || extra !== undefined) return null;

    const expected = Buffer.from(this.sign(payload));
    const given = Buffer.from(sig);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;

    const ms = Number(Buffer.from(payload, 'base64url').toString());
    return Number.isFinite(ms) ? { issuedAt: new Date(ms) } : null;
  }

  private sign(payload: string): string {
    return b64(createHmac('sha256', this.secret).update(payload).digest());
  }
}
