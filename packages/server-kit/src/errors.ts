import { type DomainError, type ErrorCode, httpStatus, type Issue, type Result } from "@bstudio/domain-core/base";

const TITLE: Record<ErrorCode, string> = {
  validation: "Invalid request",
  forbidden: "Forbidden",
  not_found: "Not found",
  conflict: "Conflict",
  payload_too_large: "Payload too large",
  scientific_validation: "Scientific validation failed",
  unsupported: "Unsupported",
  queue_full: "Queue full",
  integrity: "Integrity check failed",
  unavailable: "Service unavailable",
};

/** RFC 9457 response for a domain error. */
export function problem(e: DomainError, traceId: string): Response {
  const status = httpStatus(e.code);
  return new Response(
    JSON.stringify({
      type: "about:blank",
      title: TITLE[e.code],
      status,
      code: e.code,
      detail: e.message,
      traceId,
      recoverable: e.code !== "integrity",
      issues: e.issues ?? [],
    }),
    { status, headers: { "content-type": "application/problem+json" } },
  );
}

/** Thrown to leave a handler or roll back a transaction; the API turns it into `problem`. */
export class Refusal extends Error {
  constructor(readonly error: DomainError) {
    super(error.message);
  }
}

export function refuse(code: ErrorCode, message: string, issues?: readonly Issue[]): never {
  throw new Refusal(issues === undefined ? { code, message } : { code, message, issues });
}

/** The value of a result, or the refusal it holds. */
export function must<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw new Refusal(result.error);
  return result.value;
}
