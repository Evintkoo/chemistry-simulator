/** `fetch` against a test server, with the Origin a browser would send on a mutation. */
export function client(port: number) {
  const base = `http://127.0.0.1:${port}`;
  return (path: string, init: RequestInit & { json?: unknown; key?: string; ifMatch?: number | string } = {}) => {
    const headers = new Headers(init.headers);
    const method = init.method ?? "GET";
    if (!["GET", "HEAD", "OPTIONS"].includes(method) && !headers.has("origin")) headers.set("origin", base);
    if (init.key !== undefined) headers.set("Idempotency-Key", init.key);
    if (init.ifMatch !== undefined) headers.set("If-Match", String(init.ifMatch));
    let body = init.body;
    if (init.json !== undefined) {
      headers.set("content-type", "application/json");
      body = JSON.stringify(init.json);
    }
    return fetch(base + path, { ...init, method, headers, body });
  };
}

export type Raw = { status: number; headers: string; body: string };

/** Sends exactly these bytes over TCP; for requests `fetch` cannot make (no Host, traversal paths). */
export async function raw(port: number, request: string | Uint8Array): Promise<Raw> {
  const conn = await Deno.connect({ hostname: "127.0.0.1", port });
  try {
    const bytes = typeof request === "string" ? new TextEncoder().encode(request) : request;
    const writing = (async () => {
      let sent = 0;
      while (sent < bytes.length) sent += await conn.write(bytes.subarray(sent));
    })().catch(() => {}); // the server may answer and close before the body is all sent
    const decoder = new TextDecoder();
    const buffer = new Uint8Array(65536);
    let text = "";
    for (;;) {
      const n = await conn.read(buffer).catch(() => null);
      if (n === null) break;
      text += decoder.decode(buffer.subarray(0, n), { stream: true });
    }
    await writing;
    const split = text.indexOf("\r\n\r\n");
    return { status: Number(text.split(" ")[1]), headers: text.slice(0, split), body: text.slice(split + 4) };
  } finally {
    conn.close();
  }
}
