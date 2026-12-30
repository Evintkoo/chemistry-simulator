// RFC 8785 (JSON Canonicalization Scheme).
import { err, ok, type DomainError, type Result } from "./result.ts";

export type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };

// With the u flag a surrogate pair is one code point, so this matches lone surrogates only.
const LONE_SURROGATE = /\p{Surrogate}/u;

class Refused extends Error {}

function quote(text: string): string {
  if (LONE_SURROGATE.test(text)) throw new Refused("string holds a lone surrogate");
  return JSON.stringify(text);
}

function write(value: unknown, open: Set<object>): string {
  if (value === null || typeof value === "boolean") return String(value);
  if (typeof value === "string") return quote(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Refused("number is not finite");
    return String(value); // String(-0) is "0"
  }
  if (typeof value !== "object") throw new Refused(`${typeof value} is not a JSON value`);
  if (open.has(value)) throw new Refused("value contains itself");
  open.add(value);
  let text: string;
  if (Array.isArray(value)) {
    // Array.from visits holes too, so a sparse array is refused.
    text = `[${Array.from(value, (item: unknown) => write(item, open)).join(",")}]`;
  } else {
    const prototype: unknown = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) throw new Refused("object is not a plain object");
    const record = value as Readonly<Record<string, unknown>>;
    // The default sort compares UTF-16 code units, as the RFC asks.
    const members = Object.keys(record).sort().map((key) => `${quote(key)}:${write(record[key], open)}`);
    text = `{${members.join(",")}}`;
  }
  open.delete(value);
  return text;
}

export function canonicalize(value: Json): Result<string, DomainError> {
  try {
    return ok(write(value, new Set()));
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    return err({ code: "validation", message: error.message });
  }
}
