// Request bodies: size, memory and depth limits, then the contract.
import { Buffer } from "node:buffer";
import { type ContractName, validateContract } from "@bstudio/contracts";
import { Refusal, refuse } from "@bstudio/server-kit";
import type { Ctx } from "./app.ts";

export const MAX_JSON_BYTES = 8 * 1024 * 1024;
export const MAX_JSON_DEPTH = 32;

/** A body that stops arriving this long gives up its place. */
export const IDLE_MS = 30_000;
const IDLE_TICKS = 30;
const STALL_RETRY_AFTER_S = 5;

/**
 * `read`, or null once nothing has arrived for `idleMs` in which this server could have taken it. The limit is counted
 * in ticks of the event loop: a stretch in which the loop was blocked is one tick, however long it was, and what
 * arrived meanwhile is read before the next.
 */
async function unlessIdle<T>(read: Promise<T>, idleMs: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let left = IDLE_TICKS;
  const idle = new Promise<null>((resolve) => {
    const tick = () => {
      if (left-- === 0) resolve(null);
      else timer = setTimeout(tick, idleMs / IDLE_TICKS);
    };
    tick();
  });
  try {
    return await Promise.race([read, idle]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The whole body in one buffer, refused with 413 by its Content-Length before anything is read, or as soon as it
 * passes `limit` when it declares none.
 */
export async function readLimited(request: Request, limit: number, idleMs = IDLE_MS): Promise<Uint8Array<ArrayBuffer>> {
  const declared = request.headers.get("content-length");
  if (declared !== null && Number(declared) > limit) refuse("payload_too_large", "request body is too large");
  if (request.body === null) return new Uint8Array(0);
  // One buffer of the final size: chunks joined afterwards would hold the body twice. Untouched pages cost nothing.
  const all = new Uint8Array(declared === null ? limit : Number(declared));
  let size = 0;
  const reader = request.body.getReader();
  for (;;) {
    let step: ReadableStreamReadResult<Uint8Array> | null;
    try {
      step = await unlessIdle(reader.read(), idleMs);
    } catch {
      refuse("validation", "the request body ended early");
    }
    if (step === null) {
      reader.cancel().catch(() => {});
      // Not a bad request: on a loaded machine the sender stalls as easily as on a bad line.
      throw new Busy(STALL_RETRY_AFTER_S, "upload_stalled", "the request body stopped arriving; try again");
    }
    if (step.done) return all.subarray(0, size);
    if (size + step.value.length > all.length) {
      reader.cancel().catch(() => {});
      refuse("payload_too_large", "request body is too large");
    }
    all.set(step.value, size);
    size += step.value.length;
  }
}

/** Frees a large buffer now; the collector would let several pile up first. */
export function release(bytes: Uint8Array<ArrayBuffer>): void {
  bytes.buffer.transfer(0);
}

export type Part = { readonly filename: string | null; readonly bytes: Uint8Array<ArrayBuffer> };

const MAX_PARTS = 8;

/**
 * The parts of a multipart form as views into the body. `Request.formData()` copies a file three times, which
 * is more memory than the app container has.
 */
export function multipartParts(body: Uint8Array<ArrayBuffer>, contentType: string): Map<string, Part> {
  const bad = (): never => refuse("validation", "expected a multipart form");
  const boundary = /^multipart\/form-data\s*;.*?\bboundary=(?:"([^"]{1,200})"|([^\s;]{1,200}))/i.exec(contentType);
  const marker = boundary?.[1] ?? boundary?.[2];
  if (marker === undefined) return bad();
  const view = Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  const delimiter = Buffer.from(`--${marker}`);
  const parts = new Map<string, Part>();
  let at = view.indexOf(delimiter);
  if (at !== 0) bad();
  // Every turn starts at a delimiter; the closing one, followed by `--`, ends the form.
  for (let count = 0; view.toString("latin1", at += delimiter.length, at + 2) !== "--"; count++) {
    const headersEnd = view.indexOf("\r\n\r\n", at);
    if (count >= MAX_PARTS || headersEnd < 0 || headersEnd - at > 4096) bad();
    const headers = view.toString("utf8", at, headersEnd);
    const disposition = /^content-disposition:\s*form-data\s*;(.*)$/im.exec(headers)?.[1] ?? "";
    const name = /(?:^|;)\s*name="([^"]*)"/.exec(disposition)?.[1];
    const end = view.indexOf(Buffer.concat([Buffer.from("\r\n"), delimiter]), headersEnd + 4);
    if (name === undefined || end < 0) return bad();
    const filename = /(?:^|;)\s*filename="([^"]*)"/.exec(disposition)?.[1] ?? null;
    if (!parts.has(name)) parts.set(name, { filename, bytes: body.subarray(headersEnd + 4, end) });
    at = end + 2;
  }
  return parts;
}

/** Refused because other large bodies are being read; the client may try again. */
export class Busy extends Refusal {
  constructor(
    readonly retryAfterS: number,
    code = "upload_busy",
    message = "too many large requests at once",
  ) {
    super({
      code: "queue_full",
      message: code === "upload_busy" ? "the server is busy with other large requests; try again" : message,
      issues: [{ path: "", code, message }],
    });
  }
}

/** A few places for work that needs much memory. The others wait in line for a short time. */
export class Gate {
  #free: number;
  #waiting: (() => void)[] = [];

  constructor(slots: number, readonly waitMs: number, readonly retryAfterS: number) {
    this.#free = slots;
  }

  get free(): number {
    return this.#free;
  }

  /**
   * The returned function gives the place back. A client that left while waiting gets its turn all the same; reading
   * its body then fails at once and the place is free again.
   */
  async acquire(): Promise<() => void> {
    if (this.#free > 0) this.#free--;
    else {
      await new Promise<void>((resolve, reject) => {
        const turn = () => {
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(() => {
          this.#waiting.splice(this.#waiting.indexOf(turn), 1);
          reject(new Busy(this.retryAfterS));
        }, this.waitMs);
        this.#waiting.push(turn);
      });
    }
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      // Handed straight to the next in line, so a newcomer cannot jump the queue.
      const next = this.#waiting.shift();
      if (next) next();
      else this.#free++;
    };
  }
}

/** Nesting depth of arrays and objects, outside strings. */
export function jsonDepth(text: string): number {
  let depth = 0;
  let max = 0;
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === "{" || ch === "[") max = Math.max(max, ++depth);
    else if (ch === "}" || ch === "]") depth--;
  }
  return max;
}

export function parseJson(text: string): unknown {
  if (jsonDepth(text) > MAX_JSON_DEPTH) refuse("validation", "JSON is nested too deeply");
  try {
    return JSON.parse(text);
  } catch {
    refuse("validation", "body is not valid JSON");
  }
}

export function check<T>(name: ContractName, data: unknown): T {
  const result = validateContract(name, data);
  if (!result.ok) refuse("validation", "request does not match its schema", result.issues);
  return data as T;
}

export async function jsonBody<T>(c: Ctx, name: ContractName): Promise<T> {
  const bytes = await readLimited(c.req.raw, MAX_JSON_BYTES);
  return check<T>(name, parseJson(new TextDecoder().decode(bytes)));
}

/** A body that may be left out: none is `{}`. */
export async function optionalBody<T>(c: Ctx, name: ContractName): Promise<T> {
  const bytes = await readLimited(c.req.raw, MAX_JSON_BYTES);
  return check<T>(name, bytes.length === 0 ? {} : parseJson(new TextDecoder().decode(bytes)));
}
