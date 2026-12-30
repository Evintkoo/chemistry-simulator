import type { Result } from "@bstudio/domain-core";
import type { ClientLog } from "../clientLog.ts";
import { type ApiError, networkError, parseResponse } from "./problem.ts";
import { buildRequest, type RequestSpec } from "./request.ts";

export type SendSpec = RequestSpec & {
  /** Route pattern, for the client log. Never the URL. */
  readonly route: string;
  readonly signal?: AbortSignal | undefined;
  /** The health routes answer 503 with a normal body. */
  readonly health?: boolean;
};

export type HttpOptions = {
  readonly baseUrl: string;
  readonly fetchImpl: typeof fetch;
  readonly log: ClientLog;
  onServerVersion(v: string): void;
  sleep?(ms: number): Promise<void>;
};

const MAX_RETRIES = 2;

function isHealthBody(contentType: string | null, body: string): boolean {
  if (contentType === null || !contentType.includes("application/json")) return false;
  try {
    const value = JSON.parse(body) as { status?: unknown; checks?: unknown };
    return (value.status === "ok" || value.status === "unavailable") && typeof value.checks === "object";
  } catch {
    return false;
  }
}

export function createHttp(o: HttpOptions): <T>(spec: SendSpec) => Promise<Result<T, ApiError>> {
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  async function attempt<T>(spec: SendSpec): Promise<Result<T, ApiError>> {
    const { url, init } = buildRequest(spec);
    if (spec.signal !== undefined) init.signal = spec.signal;
    // Called as a plain function: window.fetch refuses any other `this`.
    const fetchImpl = o.fetchImpl;
    try {
      const response = await fetchImpl(o.baseUrl + url, init);
      const version = response.headers.get("x-app-version");
      if (version !== null) o.onServerVersion(version);
      const contentType = response.headers.get("content-type");
      const body = await response.text();
      if (spec.health === true && response.status === 503 && isHealthBody(contentType, body)) {
        return { ok: true, value: JSON.parse(body) as T };
      }
      return parseResponse<T>(response.status, contentType, body);
    } catch {
      // An aborted call is not a failure of the server: the caller gets the signal's reason.
      spec.signal?.throwIfAborted();
      return { ok: false, error: networkError() };
    }
  }

  return async function send<T>(spec: SendSpec): Promise<Result<T, ApiError>> {
    for (let retry = 0; ; retry += 1) {
      const result = await attempt<T>(spec);
      if (result.ok) return result;
      const { code, status, traceId } = result.error;
      const transient = code === "network" || status === 503;
      if (spec.method !== "GET" || !transient || retry === MAX_RETRIES) {
        o.log.info("client_api_error", { code, status, traceId, route: spec.route });
        return result;
      }
      await sleep(200 * 2 ** retry * (0.5 + Math.random()));
      spec.signal?.throwIfAborted();
    }
  };
}
