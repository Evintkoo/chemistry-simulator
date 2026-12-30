// The shape `useFlow` returns, for the two polled pages that wrap `runFlow` in `useQuery`.
import type { Result } from "@bstudio/domain-core";
import type { ApiError } from "@bstudio/web-client";

export type ViewState<T> = { state: "loading" } | { state: "error"; error: ApiError } | { state: "ready"; value: T };

export function toViewState<T>(q: { data?: Result<T, ApiError>; isPending: boolean }): ViewState<T> {
  if (q.data === undefined) return { state: "loading" };
  return q.data.ok ? { state: "ready", value: q.data.value } : { state: "error", error: q.data.error };
}
