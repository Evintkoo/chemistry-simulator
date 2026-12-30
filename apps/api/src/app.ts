/// <reference lib="deno.ns" />
import { Hono } from "hono";
import type { Context } from "hono";
import { routePath } from "hono/route";
import { fingerprint } from "@bstudio/domain-core/base";
import { type Config, type Log, problem, Refusal, refuse, type Sql } from "@bstudio/server-kit";
import { MAX_FILE_BYTES } from "@bstudio/domain-core/structure";
import { Busy, Gate, MAX_JSON_BYTES } from "./body.ts";
import { guard } from "./guard.ts";
import { serveStatic } from "./static.ts";

export type Deps = {
  sql: Sql;
  config: Config;
  log: Log;
  migrationsDir?: string;
  ssePollMs?: number;
  sseHeartbeatMs?: number;
  liveHeartbeatMs?: number;
  /** Aborted on SIGTERM, so open event streams end and the server can stop. */
  shutdown?: AbortSignal;
  /** Places for requests that need much memory. */
  large?: Gate;
};

export type Env = { Variables: { traceId: string } };
export type App = Hono<Env>;
export type Ctx = Context<Env>;
export type Mount = (app: App, deps: Deps) => void;

export const CONTENT_SECURITY_POLICY =
  "default-src 'self'; script-src 'self'; style-src 'self'; worker-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

/**
 * The app container has 512 MiB. Measured on 2026-12-30 (Deno 2.9.0, macOS): one 64 MiB import peaks at 355 MB of
 * resident memory, process included (258 MB for a file of newlines), so a second place does not fit.
 */
export const LARGE_SLOTS = 1;
const LARGE_WAIT_MS = 10_000;
const RETRY_AFTER_S = 5;
/** Bodies up to this size need no place. */
const SMALL_BODY_BYTES = 1024 * 1024;
/** Boundaries, headers and the options part around an uploaded file. */
export const MAX_IMPORT_BYTES = MAX_FILE_BYTES + 64 * 1024;

const isApi = (path: string) => /^\/(api|health)(\/|$)/.test(path);

// SQLSTATEs that only a bad request value can cause.
const BAD_VALUE = ["22P02", "22P05", "22021", "22003", "22007", "22008", "23514"];

export function createApp(deps: Deps, mounts: readonly Mount[]): App {
  const app: App = new Hono<Env>();

  // First middleware: covers API, static files and health.
  app.use("*", async (c, next) => {
    const started = performance.now();
    const traceId = crypto.randomUUID();
    c.set("traceId", traceId);
    const verdict = guard({
      method: c.req.method,
      host: c.req.header("host") ?? null,
      origin: c.req.header("origin") ?? null,
    }, deps.config.port);
    let route = "guard";
    if (verdict === "ok") {
      await next();
      route = routePath(c, -1);
    } else {
      deps.log({ event: "request_refused", reason: verdict, trace_id: traceId });
      c.res = problem({ code: "forbidden", message: `request refused: ${verdict}` }, traceId);
    }
    c.res.headers.set("x-app-version", deps.config.appVersion);
    c.res.headers.set("content-security-policy", CONTENT_SECURITY_POLICY);
    if (isApi(c.req.path)) c.res.headers.set("cache-control", "no-store");
    deps.log({
      event: "http_request",
      method: c.req.method,
      route,
      status: c.res.status,
      duration_ms: Math.round(performance.now() - started),
      trace_id: traceId,
    });
  });

  // One large body in memory at a time, from the first byte until its handler is done.
  const large = deps.large ??= new Gate(LARGE_SLOTS, LARGE_WAIT_MS, RETRY_AFTER_S);
  app.use("*", async (c, next) => {
    if (c.req.raw.body === null) return await next();
    const declared = c.req.header("content-length");
    const limit = c.req.path.endsWith("/imports") ? MAX_IMPORT_BYTES : MAX_JSON_BYTES;
    if (declared !== undefined && Number(declared) > limit) refuse("payload_too_large", "request body is too large");
    if (declared !== undefined && Number(declared) <= SMALL_BODY_BYTES) return await next();
    const done = await large.acquire();
    try {
      await next();
    } finally {
      done();
    }
  });

  app.onError(async (error, c) => {
    const traceId = c.get("traceId");
    if (error instanceof Refusal) {
      const response = problem(error.error, traceId);
      if (error instanceof Busy) response.headers.set("retry-after", String(error.retryAfterS));
      return response;
    }
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string" && BAD_VALUE.includes(code)) {
      return problem({ code: "validation", message: "a value in the request is not acceptable" }, traceId);
    }
    deps.log({ event: "internal_error", fingerprint: await fingerprint(String(error.message)), trace_id: traceId });
    return problem({ code: "unavailable", message: "the request could not be completed" }, traceId);
  });

  app.notFound(async (c) => {
    if (!isApi(c.req.path) && deps.config.webDir !== null && (c.req.method === "GET" || c.req.method === "HEAD")) {
      const file = await serveStatic(deps.config.webDir, new URL(c.req.url).pathname);
      if (file !== null) return file;
    }
    return problem({ code: "not_found", message: "not found" }, c.get("traceId"));
  });

  for (const mount of mounts) mount(app, deps);
  return app;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

/** A path parameter that must be a UUID; anything else names nothing. */
export function uuidParam(c: Ctx, name: string): string {
  const value = c.req.param(name);
  if (!isUuid(value)) refuse("not_found", "not found");
  return value.toLowerCase();
}

export function idempotencyKey(c: Ctx): string {
  const key = c.req.header("Idempotency-Key") ?? "";
  if (key.length < 8 || key.length > 128) refuse("validation", "Idempotency-Key must have 8 to 128 characters");
  return key;
}

/** `If-Match` is the decimal row version, unquoted. */
export function ifMatch(c: Ctx): number {
  const text = c.req.header("If-Match") ?? "";
  if (!/^[0-9]{1,9}$/.test(text)) refuse("validation", "If-Match must be the row version");
  return Number(text);
}
