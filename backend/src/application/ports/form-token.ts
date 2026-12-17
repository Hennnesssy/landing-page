/** Signed, timestamped token handed out when the form is loaded; proves how long the form was open. */
export interface FormTokenService {
  issue(): string;
  verify(token: string): { issuedAt: Date } | null;
}
