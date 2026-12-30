import type { DomainError, Result } from "@bstudio/domain-core/base";

export type BsarPrefix = {
  readonly dtype: "f64" | "f32" | "u32" | "i32";
  readonly shape: readonly number[];
  readonly units: string;
  readonly payloadBytes: number;
  readonly payloadOffset: number;
};

export const DTYPE_BYTES = { f64: 8, f32: 4, u32: 4, i32: 4 } as const;

const bad = (message: string): Result<never, DomainError> => ({ ok: false, error: { code: "integrity", message } });

const isCount = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

/** Reads the header from the first bytes of a .bsar file; `prefix` must cover the whole header. */
export function readBsarHeader(prefix: Uint8Array): Result<BsarPrefix, DomainError> {
  if (prefix.length < 12) return bad("bsar prefix too short");
  if (String.fromCharCode(...prefix.subarray(0, 4)) !== "BSAR") return bad("bsar magic");
  const view = new DataView(prefix.buffer, prefix.byteOffset, prefix.byteLength);
  if (view.getUint16(4, true) !== 1 || view.getUint16(6, true) !== 0) return bad("bsar version");
  const length = view.getUint32(8, true);
  const payloadOffset = 12 + length;
  if (payloadOffset % 64 !== 0 || prefix.length < payloadOffset) return bad("bsar header length");
  let header: Record<string, unknown>;
  try {
    header = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(prefix.subarray(12, payloadOffset)));
  } catch {
    return bad("bsar header json");
  }
  const { dtype, shape, units, payload_bytes } = header ?? {};
  if (typeof dtype !== "string" || !Object.hasOwn(DTYPE_BYTES, dtype)) return bad("bsar dtype");
  if (!Array.isArray(shape) || shape.length === 0 || !shape.every(isCount) || typeof units !== "string") {
    return bad("bsar shape or units");
  }
  const size = shape.reduce((a, b) => a * b, DTYPE_BYTES[dtype as keyof typeof DTYPE_BYTES]);
  if (!isCount(payload_bytes) || size !== payload_bytes) return bad("bsar payload length");
  return {
    ok: true,
    value: { dtype: dtype as BsarPrefix["dtype"], shape, units, payloadBytes: payload_bytes, payloadOffset },
  };
}
