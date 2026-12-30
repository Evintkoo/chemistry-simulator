// Program contract C5. ErrorCode and Issue are declared in contracts (P7).
import type { ErrorCode, Issue } from "@bstudio/contracts";

export type { ErrorCode, Issue };
export type Result<T, E> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };
export type DomainError = { readonly code: ErrorCode; readonly message: string; readonly issues?: readonly Issue[] };
export type Brand<T, B extends string> = T & { readonly __brand: B };

export const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
export const err = <E>(error: E): Result<never, E> => ({ ok: false, error });

const HTTP_STATUS: Readonly<Record<ErrorCode, number>> = {
  validation: 400,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  payload_too_large: 413,
  scientific_validation: 422,
  unsupported: 422,
  queue_full: 429,
  integrity: 500,
  unavailable: 503,
};

export function httpStatus(code: ErrorCode): number {
  return HTTP_STATUS[code];
}
