export interface CaptchaVerifier {
  /** Resolves true only for a valid, unused token. Must not throw on provider outages (fail closed). */
  verify(token: string | undefined, remoteIp: string): Promise<boolean>;
}
