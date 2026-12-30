import type { LiveControl } from "@bstudio/contracts";
import type { Result } from "@bstudio/domain-core";
import { type ApiError, networkError, parseResponse } from "../api/problem.ts";
import { buildRequest } from "../api/request.ts";

/** Pause, resume and speed of a running attempt. 409 (`conflict`) when the run is already final. */
export async function setLiveControl(
  attemptId: string,
  control: LiveControl,
  options: { readonly baseUrl?: string; readonly fetchImpl?: typeof fetch; readonly signal?: AbortSignal } = {},
): Promise<Result<void, ApiError>> {
  const { url, init } = buildRequest({
    method: "PUT",
    path: `${options.baseUrl ?? ""}/api/v1/attempts/${encodeURIComponent(attemptId)}/live-control`,
    body: control,
  });
  if (options.signal !== undefined) init.signal = options.signal;
  const fetchImpl = options.fetchImpl ?? ((input: RequestInfo | URL, i?: RequestInit) => fetch(input, i));
  try {
    const response = await fetchImpl(url, init);
    return parseResponse<void>(response.status, response.headers.get("content-type"), await response.text());
  } catch {
    options.signal?.throwIfAborted();
    return { ok: false, error: networkError() };
  }
}
