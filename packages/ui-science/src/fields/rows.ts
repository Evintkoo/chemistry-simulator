import type { ArtifactInfo } from "@bstudio/contracts";
import type { Result } from "@bstudio/domain-core";

export type TypedArray = Float64Array | Float32Array | Uint32Array | Int32Array;
export type ReadErrorCode = "shape" | "range" | "length" | "header" | "integrity" | "http";
export type RowSource = (offset: number, count: number, signal?: AbortSignal) => Promise<Result<Uint8Array, ReadErrorCode>>;

/** The API's limit. A copy, as UI packages take only types from contracts; rows.test.ts keeps it equal. */
export const MAX_ARTIFACT_CHUNK_BYTES = 8_388_608;
const MAX_READ_BYTES = 268_435_456;
// Payloads are little-endian, as is every platform the app runs on.
const ARRAYS = { f64: Float64Array, f32: Float32Array, u32: Uint32Array, i32: Int32Array };

const fail = (error: ReadErrorCode) => ({ ok: false as const, error });

/** Bytes of one row of dimension 0. */
export function rowBytes(a: ArtifactInfo): Result<number, "shape"> {
  const { dtype, shape } = a;
  if (dtype === null || shape === null || shape.length < 1 || shape.length > 4) return { ok: false, error: "shape" };
  if (!shape.every((n) => Number.isSafeInteger(n) && n >= 0)) return { ok: false, error: "shape" };
  const size = ARRAYS[dtype].BYTES_PER_ELEMENT;
  const total = shape.reduce((product, n) => product * n, size);
  const row = shape.slice(1).reduce((product, n) => product * n, size);
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(row)) return { ok: false, error: "shape" };
  return { ok: true, value: row };
}

/** Splits a row range into requests the API accepts. */
export function planRows(a: ArtifactInfo, offset: number, count: number): Result<{ offset: number; count: number }[], ReadErrorCode> {
  const row = rowBytes(a);
  if (!row.ok) return row;
  const rows = a.shape![0]!;
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(count) || offset < 0 || count < 0 || offset + count > rows) return fail("range");
  if (count * row.value > MAX_READ_BYTES || row.value > MAX_ARTIFACT_CHUNK_BYTES) return fail("range");
  const perWindow = row.value === 0 ? Math.max(count, 1) : Math.floor(MAX_ARTIFACT_CHUNK_BYTES / row.value);
  const windows: { offset: number; count: number }[] = [];
  for (let at = 0; at < count; at += perWindow) windows.push({ offset: offset + at, count: Math.min(perWindow, count - at) });
  return { ok: true, value: windows };
}

export async function readRows(
  src: RowSource,
  a: ArtifactInfo,
  offset: number,
  count: number,
  signal?: AbortSignal,
): Promise<Result<TypedArray, ReadErrorCode>> {
  const plan = planRows(a, offset, count);
  if (!plan.ok) return plan;
  // A plan is only made for a shape and a dtype that have rows.
  const row = rowBytes(a) as { ok: true; value: number };
  const bytes = new Uint8Array(count * row.value);
  for (const window of plan.value) {
    signal?.throwIfAborted();
    const read = await src(window.offset, window.count, signal);
    signal?.throwIfAborted();
    if (!read.ok) return read;
    if (read.value.byteLength !== window.count * row.value) return fail("length");
    bytes.set(read.value, (window.offset - offset) * row.value);
  }
  return { ok: true, value: new ARRAYS[a.dtype!](bytes.buffer) };
}

function problemCode(body: Uint8Array): unknown {
  try {
    return (JSON.parse(new TextDecoder().decode(body)) as { code?: unknown }).code;
  } catch {
    return null;
  }
}

export function interpretRowResponse(
  a: ArtifactInfo,
  offset: number,
  r: { status: number; headers: Headers; body: Uint8Array },
): Result<Uint8Array, ReadErrorCode> {
  if (r.status !== 200) return fail(problemCode(r.body) === "integrity" ? "integrity" : "http");
  if (r.headers.get("X-Bsim-Dtype") !== a.dtype || r.headers.get("X-Bsim-Offset") !== String(offset)) return fail("header");
  return { ok: true, value: r.body };
}

export function httpRowSource(baseUrl: string, a: ArtifactInfo, fetchImpl: typeof fetch): RowSource {
  return async (offset, count, signal) => {
    const url = `${baseUrl}/api/v1/artifacts/${encodeURIComponent(a.id)}/data?offset=${offset}&count=${count}`;
    try {
      const response = await fetchImpl(url, signal === undefined ? {} : { signal });
      const body = new Uint8Array(await response.arrayBuffer());
      return interpretRowResponse(a, offset, { status: response.status, headers: response.headers, body });
    } catch {
      signal?.throwIfAborted();
      return fail("http");
    }
  };
}
