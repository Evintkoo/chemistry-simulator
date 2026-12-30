import type { LiveHeader } from "@bstudio/contracts";
import { LIVE_MAGIC, LIVE_MAX_FRAME_BYTES } from "@bstudio/contracts";
import type { Result } from "@bstudio/domain-core";

export type LiveFrame = { readonly header: LiveHeader; readonly arrays: Readonly<Record<string, Float32Array>> };
export type LiveDecodeError = "magic" | "version" | "header" | "length";

const fail = (error: LiveDecodeError) => ({ ok: false as const, error });

function parseHeader(bytes: Uint8Array): LiveHeader | null {
  try {
    const header = JSON.parse(new TextDecoder().decode(bytes)) as Partial<LiveHeader>;
    if (header.kind !== "atoms" && header.kind !== "density") return null;
    if (typeof header.seq !== "number" || typeof header.step !== "number" || !Array.isArray(header.arrays)) return null;
    return header as LiveHeader;
  } catch {
    return null;
  }
}

/** One L2 frame. The arrays are aligned copies, so the input may be reused. */
export function decodeLive(bytes: Uint8Array): Result<LiveFrame, LiveDecodeError> {
  if (bytes.byteLength < 12 || bytes.byteLength > LIVE_MAX_FRAME_BYTES) return fail("length");
  if (new TextDecoder().decode(bytes.subarray(0, 4)) !== LIVE_MAGIC) return fail("magic");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4, true) !== 1) return fail("version");
  let at = 12 + view.getUint32(8, true);
  if (at > bytes.byteLength) return fail("length");
  const header = parseHeader(bytes.subarray(12, at));
  if (header === null) return fail("header");

  const arrays: Record<string, Float32Array> = {};
  for (const { name, shape } of header.arrays) {
    const length = shape.reduce((product, n) => product * n, 1);
    if (!Number.isSafeInteger(length) || length < 0 || at + 4 * length > bytes.byteLength) return fail("length");
    // Payloads are little-endian, as is every platform the app runs on.
    arrays[name] = new Float32Array(bytes.slice(at, at + 4 * length).buffer);
    at += 4 * length;
  }
  return at === bytes.byteLength ? { ok: true, value: { header, arrays } } : fail("length");
}
