import type { Issue, Problem } from "@bstudio/contracts";
import type { ErrorCode, Result } from "@bstudio/domain-core";

export type ApiError = {
  readonly code: ErrorCode | "network";
  readonly status: number | null;
  readonly traceId: string | null;
  readonly message: string;
  readonly recoverable: boolean;
  readonly issues: readonly Issue[];
};

export function networkError(): ApiError {
  return { code: "network", status: null, traceId: null, message: "network error", recoverable: true, issues: [] };
}

function unexpected(status: number): ApiError {
  return { code: "unavailable", status, traceId: null, message: "unexpected response", recoverable: status >= 500, issues: [] };
}

function parseJson(body: string): { value: unknown } | null {
  try {
    return { value: JSON.parse(body) };
  } catch {
    return null;
  }
}

function isProblem(value: unknown): value is Problem {
  if (typeof value !== "object" || value === null) return false;
  const p = value as Partial<Problem>;
  return typeof p.code === "string" && typeof p.traceId === "string" && typeof p.detail === "string";
}

export function parseResponse<T>(status: number, contentType: string | null, body: string): Result<T, ApiError> {
  const success = status >= 200 && status < 300;
  if (success && status === 204) return { ok: true, value: undefined as T };
  const json = contentType !== null && contentType.includes("json") ? parseJson(body) : null;
  if (json === null) return { ok: false, error: unexpected(status) };
  if (success) return { ok: true, value: json.value as T };
  const p = json.value;
  if (!isProblem(p)) return { ok: false, error: unexpected(status) };
  return {
    ok: false,
    error: { code: p.code, status, traceId: p.traceId, message: p.detail, recoverable: p.recoverable === true, issues: p.issues ?? [] },
  };
}
