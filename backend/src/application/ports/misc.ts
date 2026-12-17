export interface Clock { now(): Date }
export interface IdGenerator { next(): string }

/** Never pass personal data (names, phones, messages) to the logger. */
export interface Logger {
  info(obj: Record<string, unknown>, msg?: string): void;
  warn(obj: Record<string, unknown>, msg?: string): void;
  error(obj: Record<string, unknown>, msg?: string): void;
}
