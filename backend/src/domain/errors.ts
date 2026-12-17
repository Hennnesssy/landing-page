export abstract class AppError extends Error {
  abstract readonly code: string;
  abstract readonly httpStatus: number;
  /** Safe to show to API clients. */
  get publicMessage(): string { return this.message; }
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class ValidationError extends AppError {
  readonly code = 'VALIDATION_ERROR';
  readonly httpStatus = 400;
  constructor(message = 'Invalid request data', public readonly fields?: Record<string, string>) {
    super(message);
  }
}

export class RateLimitError extends AppError {
  readonly code = 'RATE_LIMITED';
  readonly httpStatus = 429;
  constructor(public readonly retryAfterSec: number, message = 'Too many requests') {
    super(message);
  }
}

export class CaptchaError extends AppError {
  readonly code = 'CAPTCHA_FAILED';
  readonly httpStatus = 400;
  constructor(message = 'Captcha verification failed') { super(message); }
}

export class NotFoundError extends AppError {
  readonly code = 'NOT_FOUND';
  readonly httpStatus = 404;
  constructor(message = 'Not found') { super(message); }
}

export class UnauthorizedError extends AppError {
  readonly code = 'UNAUTHORIZED';
  readonly httpStatus = 401;
  constructor(message = 'Unauthorized') { super(message); }
}

export class ForbiddenError extends AppError {
  readonly code = 'FORBIDDEN';
  readonly httpStatus = 403;
  constructor(message = 'Forbidden') { super(message); }
}

export class InvalidTransitionError extends AppError {
  readonly code = 'INVALID_TRANSITION';
  readonly httpStatus = 409;
  constructor(from: string, to: string) { super(`Cannot change status from "${from}" to "${to}"`); }
}

/** Raised by Notifier adapters. Never exposed to HTTP clients (the lead is already saved). */
export class NotifierError extends AppError {
  readonly code = 'NOTIFIER_ERROR';
  readonly httpStatus = 502;
  override get publicMessage(): string { return 'Notification service error'; }
  constructor(
    message: string,
    public readonly opts: { retryable: boolean; retryAfterSec?: number; errorCode?: string; notModified?: boolean } = { retryable: true },
  ) {
    super(message);
  }
  get retryable() { return this.opts.retryable; }
  get retryAfterSec() { return this.opts.retryAfterSec; }
}
