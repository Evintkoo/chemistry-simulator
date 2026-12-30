// Decoder of the .bsar array file (program contract C3).
import { err, ok, type DomainError, type Result } from "./result.ts";

export type BsarHeaderView = { name: string; dtype: "f64"|"f32"|"u32"|"i32"; shape: readonly number[]; units: string; payload_bytes: number };
export type BsarArray = { readonly header: BsarHeaderView; readonly data: Float64Array | Float32Array | Uint32Array | Int32Array };

const PREFIX_BYTES = 12;
const ALIGNMENT = 64;
const MAGIC = [0x42, 0x53, 0x41, 0x52]; // "BSAR"
const HEADER_KEYS = "dtype,name,payload_bytes,shape,units";

function broken(message: string): Result<never, DomainError> {
  return err({ code: "integrity", message });
}

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function parseHeader(bytes: Uint8Array): BsarHeaderView | null {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || Object.keys(value).sort().join(",") !== HEADER_KEYS) return null;
  const { name, dtype, shape, units, payload_bytes } = value as Record<string, unknown>;
  if (typeof name !== "string" || typeof units !== "string" || !isCount(payload_bytes)) return null;
  if (dtype !== "f64" && dtype !== "f32" && dtype !== "u32" && dtype !== "i32") return null;
  if (!Array.isArray(shape) || shape.length === 0 || !shape.every(isCount)) return null;
  return { name, dtype, shape, units, payload_bytes };
}

// DataView reads are little-endian on every machine and need no alignment of the input.
function readPayload(dtype: BsarHeaderView["dtype"], view: DataView): BsarArray["data"] {
  switch (dtype) {
    case "f64": return Float64Array.from({ length: view.byteLength / 8 }, (_, i) => view.getFloat64(8 * i, true));
    case "f32": return Float32Array.from({ length: view.byteLength / 4 }, (_, i) => view.getFloat32(4 * i, true));
    case "u32": return Uint32Array.from({ length: view.byteLength / 4 }, (_, i) => view.getUint32(4 * i, true));
    case "i32": return Int32Array.from({ length: view.byteLength / 4 }, (_, i) => view.getInt32(4 * i, true));
  }
}

export function decodeBsar(bytes: Uint8Array): Result<BsarArray, DomainError> {
  if (bytes.length < PREFIX_BYTES) return broken("bsar: shorter than the prefix");
  if (!MAGIC.every((byte, i) => bytes[i] === byte)) return broken("bsar: bad magic");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(4, true) !== 1) return broken("bsar: unknown version");
  if (view.getUint16(6, true) !== 0) return broken("bsar: reserved field is not zero");
  const offset = PREFIX_BYTES + view.getUint32(8, true);
  if (offset % ALIGNMENT !== 0) return broken("bsar: payload is not aligned");
  if (offset > bytes.length) return broken("bsar: truncated header");
  const header = parseHeader(bytes.subarray(PREFIX_BYTES, offset));
  if (header === null) return broken("bsar: bad header");
  const itemBytes = header.dtype === "f64" ? 8 : 4;
  const expected = header.shape.reduce((product, size) => product * size, itemBytes);
  if (expected !== header.payload_bytes) return broken("bsar: shape does not match the payload size");
  if (bytes.length - offset !== header.payload_bytes) return broken("bsar: file length does not match the header");
  return ok({ header, data: readPayload(header.dtype, new DataView(bytes.buffer, bytes.byteOffset + offset, header.payload_bytes)) });
}
