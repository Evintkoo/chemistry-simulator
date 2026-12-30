// Web Crypto, so the same code runs in Deno, Node and browsers.
import type { Sha256Hex } from "./brands.ts";

export async function sha256Hex(data: Uint8Array | string): Promise<Sha256Hex> {
  // The copy gives digest() a plain ArrayBuffer view whatever the caller's buffer is.
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("") as Sha256Hex;
}

export async function fingerprint(message: string): Promise<string> {
  return (await sha256Hex(message)).slice(0, 12);
}
