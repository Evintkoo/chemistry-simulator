// Request bodies: size and depth limits, then the contract.
import { type ContractName, validateContract } from "@bstudio/contracts";
import { refuse } from "@bstudio/server-kit";
import type { Ctx } from "./app.ts";

export const MAX_JSON_BYTES = 8 * 1024 * 1024;
export const MAX_JSON_DEPTH = 32;

/** The whole body, refused with 413 as soon as it passes `limit`. */
export async function readLimited(request: Request, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (request.body !== null) {
    for await (const chunk of request.body) {
      size += chunk.length;
      // Leaving the loop cancels the stream.
      if (size > limit) refuse("payload_too_large", "request body is too large");
      chunks.push(chunk);
    }
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return all;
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
