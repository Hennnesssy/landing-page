import type { CaptchaVerifier } from '../../application/ports/captcha-verifier.js';
import type { Logger } from '../../application/ports/misc.js';

export class TurnstileVerifier implements CaptchaVerifier {
  constructor(
    private readonly opts: {
      secret: string;
      verifyUrl: string;
      expectedHostname?: string | undefined;
      logger: Logger;
      fetchImpl?: typeof fetch;
    },
  ) {}

  async verify(token: string | undefined, remoteIp: string): Promise<boolean> {
    if (!token || token.length > 2048) return false;
    try {
      const body = new URLSearchParams({ secret: this.opts.secret, response: token, remoteip: remoteIp });
      const res = await (this.opts.fetchImpl ?? fetch)(this.opts.verifyUrl, {
        method: 'POST',
        body,
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) {
        this.opts.logger.warn({ status: res.status }, 'turnstile siteverify http error');
        return false;
      }
      const data = (await res.json()) as { success?: boolean; hostname?: string; 'error-codes'?: string[] };
      if (!data.success) {
        this.opts.logger.info({ codes: data['error-codes'] }, 'turnstile rejected token');
        return false;
      }
      if (this.opts.expectedHostname && data.hostname !== this.opts.expectedHostname) {
        this.opts.logger.warn({ hostname: data.hostname }, 'turnstile hostname mismatch');
        return false;
      }
      return true;
    } catch {
      this.opts.logger.warn({}, 'turnstile verification unavailable (failing closed)');
      return false;
    }
  }
}
