import { readdirSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import type { LiveControlState, StreamEvent } from "../../packages/contracts/src/api.ts";

/** One scripted answer. `bytes` may be a number array: browser tests cannot send typed arrays to the server. */
export type Reply = {
  status: number;
  headers?: Record<string, string>;
  json?: unknown;
  bytes?: Uint8Array | readonly number[];
  /** `bytes` is a whole artifact of rows this long: a read is answered with the rows its query asks for. */
  rowBytes?: number;
  sse?: readonly StreamEvent[];
  hang?: true;
  /** The live preview: the control state, then these frame files (from the repository root), one every `everyMs`,
   *  then the end message if `end`, else the stream stays open. */
  live?: { files: readonly string[]; everyMs: number; control?: LiveControlState; end?: true };
};
/**
 * Keyed by "METHOD /path" (the literal path, no query). Replies are used in order; the last one repeats.
 * A key "METHOD /path?cursor=c" answers that page only ("?cursor=" the first), whatever was asked before.
 */
export type Routes = Record<string, readonly Reply[]>;
export type RecordedRequest = {
  method: string;
  path: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  body: unknown;
};
export type TestServer = { url: string; requests: RecordedRequest[]; openStreams(): number; close(): Promise<void> };

type Response = { content?: Record<string, { schema?: object }> };
type OpenApi = {
  paths: Record<string, Record<string, { responses: Record<string, Response> }>>;
  components: { schemas: Record<string, object> };
};
type Ajv = {
  addSchema(schema: object): void;
  compile(schema: object): ((data: unknown) => boolean) & { errors?: unknown };
  errorsText(errors: unknown): string;
};
type Check = (method: string, path: string, status: number, body: unknown) => string | null;

const contracts = new URL("../../packages/contracts/", import.meta.url);

/** Checks a success body against the schema openapi.yaml names for it (decision W20). */
function contractCheck(): Check {
  // yaml and ajv are dependencies of the contracts package, not of the root.
  const require = createRequire(new URL("package.json", contracts));
  const { parse } = require("yaml") as { parse(text: string): OpenApi };
  const { Ajv2020 } = require("ajv/dist/2020.js") as { Ajv2020: new (o: object) => Ajv };
  // openapi.yaml refers to the contract schemas by file; they are registered under their own $id.
  const base = "https://bstudio.invalid/";
  const absolute = <T,>(value: T): T =>
    JSON.parse(
      JSON.stringify(value)
        .replaceAll('"./schemas/', `"${base}schemas/`)
        .replaceAll('"#/components/', `"${base}openapi#/components/`),
    ) as T;
  const doc = parse(readFileSync(new URL("openapi.yaml", contracts), "utf8"));
  const ajv = new Ajv2020({ strict: false, validateFormats: false });
  for (const file of readdirSync(new URL("schemas/", contracts))) {
    ajv.addSchema(JSON.parse(readFileSync(new URL(`schemas/${file}`, contracts), "utf8")) as object);
  }
  ajv.addSchema({ $id: `${base}openapi`, components: absolute(doc.components) });
  const paths = Object.entries(doc.paths).map(([template, operations]) => ({
    pattern: new RegExp(`^${template.replace(/^\/api\/v1/, "").replace(/\{[^}]+\}/g, "[^/]+")}$`),
    literal: !template.includes("{"),
    operations,
  }));
  paths.sort((a, b) => Number(b.literal) - Number(a.literal));

  return (method, path, status, body) => {
    const relative = path.replace(/^\/api\/v1/, "");
    const operation = paths.find((p) => p.pattern.test(relative))?.operations[method.toLowerCase()];
    // A 503 health body is the HealthResponse of the success row.
    const response = operation?.responses[String(status)];
    const schema = response?.content?.["application/json"]?.schema;
    if (schema === undefined) return null;
    const validate = ajv.compile(absolute(schema));
    return validate(body) ? null : `${method} ${path} ${status}: ${ajv.errorsText(validate.errors)}`;
  };
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString("utf8");
  if (text === "") return null;
  return req.headers["content-type"]?.includes("json") ? (JSON.parse(text) as unknown) : text;
}

function cors(req: IncomingMessage, res: ServerResponse): void {
  res.setHeader("Access-Control-Allow-Origin", req.headers.origin ?? "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE");
  res.setHeader("Access-Control-Allow-Headers", req.headers["access-control-request-headers"] ?? "*");
  res.setHeader("Access-Control-Expose-Headers", "etag, x-app-version, x-bsim-dtype, x-bsim-offset, x-bsim-shape");
}

export async function startTestServer(routes: Routes): Promise<TestServer> {
  const requests: RecordedRequest[] = [];
  const served = new Map<string, number>();
  const streams = new Set<ServerResponse>();
  const violations: string[] = [];
  let check: Check | undefined;
  const violation = (method: string, path: string, status: number, body: unknown): string | null => {
    check ??= contractCheck();
    const found = check(method, path, status, body);
    if (found !== null) violations.push(found);
    return found;
  };

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    cors(req, res);
    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }
    const url = new URL(req.url ?? "/", "http://localhost");
    const method = req.method ?? "GET";
    requests.push({
      method,
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      headers: Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, String(v)])),
      body: await readBody(req),
    });
    const path = `${method} ${url.pathname}`;
    const page = `${path}?cursor=${url.searchParams.get("cursor") ?? ""}`;
    const key = routes[page] === undefined ? path : page;
    const replies = routes[key] ?? [];
    const index = served.get(key) ?? 0;
    served.set(key, index + 1);
    const reply = replies[Math.min(index, replies.length - 1)];
    if (reply === undefined) {
      res.writeHead(404).end();
      return;
    }
    if (reply.hang) return;

    const headers = reply.headers ?? {};
    if (reply.sse !== undefined) {
      for (const event of reply.sse) {
        if (violation(method, url.pathname, reply.status, event) !== null) break;
      }
      streams.add(res);
      res.on("close", () => streams.delete(res));
      res.writeHead(reply.status, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", ...headers });
      res.flushHeaders();
      for (const event of reply.sse) {
        res.write(`id: ${event.seq}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      }
      return;
    }
    if (reply.live !== undefined) {
      streams.add(res);
      res.on("close", () => streams.delete(res));
      res.writeHead(reply.status, { "Content-Type": "application/octet-stream", ...headers });
      res.flushHeaders();
      const send = (payload: Buffer, length = payload.length) => {
        const prefix = Buffer.alloc(4);
        prefix.writeUInt32LE(length);
        res.write(Buffer.concat([prefix, payload]));
      };
      if (reply.live.control !== undefined) send(Buffer.from(JSON.stringify(reply.live.control)));
      for (const file of reply.live.files) {
        if (res.destroyed) return;
        send(readFileSync(new URL(`../../${file}`, import.meta.url)));
        await new Promise((resolve) => setTimeout(resolve, reply.live!.everyMs));
      }
      // LIVE_END: the run is final.
      if (reply.live.end) res.end(Buffer.from([255, 255, 255, 255]));
      return;
    }
    if (reply.bytes !== undefined) {
      let body = Buffer.from(Uint8Array.from(reply.bytes));
      if (reply.rowBytes !== undefined) {
        const query = new URL(req.url!, "http://local").searchParams;
        const offset = Number(query.get("offset"));
        res.setHeader("X-Bsim-Offset", String(offset));
        body = body.subarray(offset * reply.rowBytes, (offset + Number(query.get("count"))) * reply.rowBytes);
      }
      res.writeHead(reply.status, { "Content-Type": "application/octet-stream", ...headers });
      res.end(body);
      return;
    }
    if (reply.json !== undefined) {
      const success = reply.status < 300 || url.pathname.endsWith("/health/ready");
      const found = success ? violation(method, url.pathname, reply.status, reply.json) : null;
      if (found !== null) {
        res.writeHead(500, { "Content-Type": "text/plain" }).end(found);
        return;
      }
      const type = reply.status < 400 ? "application/json" : "application/problem+json";
      res.writeHead(reply.status, { "Content-Type": type, ...headers });
      res.end(JSON.stringify(reply.json));
      return;
    }
    res.writeHead(reply.status, headers).end();
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      violations.push(String(error));
      res.destroy();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    openStreams: () => streams.size,
    /** Rejects when a reply broke the contract. */
    async close() {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (violations.length > 0) throw new Error(violations.join("\n"));
    },
  };
}
