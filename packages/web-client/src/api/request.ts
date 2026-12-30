export type RequestSpec = {
  readonly method: string;
  readonly path: string;
  readonly body?: unknown;
  readonly idempotencyKey?: string;
  readonly ifMatch?: number;
};

// A FormData body sets its own multipart Content-Type; everything else is JSON.
export function buildRequest(r: RequestSpec): { url: string; init: RequestInit } {
  const headers: Record<string, string> = {};
  const init: RequestInit = { method: r.method, headers };
  if (r.body instanceof FormData) {
    init.body = r.body;
  } else if (r.body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(r.body);
  }
  if (r.idempotencyKey !== undefined) headers["Idempotency-Key"] = r.idempotencyKey;
  if (r.ifMatch !== undefined) headers["If-Match"] = String(r.ifMatch);
  return { url: r.path, init };
}

export function queryString(query: object): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined) params.set(name, String(value));
  }
  const text = params.toString();
  return text === "" ? "" : `?${text}`;
}
