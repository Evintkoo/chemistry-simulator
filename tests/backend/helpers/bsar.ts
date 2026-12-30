// Test-side .bsar writer (program C3), written apart from the production reader.
export type Dtype = "f64" | "f32" | "u32" | "i32";

const ARRAYS = { f64: Float64Array, f32: Float32Array, u32: Uint32Array, i32: Int32Array };

export function writeBsar(
  name: string,
  dtype: Dtype,
  shape: readonly number[],
  units: string,
  values: ArrayLike<number>,
): Uint8Array<ArrayBuffer> {
  const payload = new Uint8Array(ARRAYS[dtype].from(values as number[]).buffer);
  const json = JSON.stringify({ name, dtype, shape, units, payload_bytes: payload.length });
  const offset = Math.ceil((12 + json.length) / 64) * 64;
  const out = new Uint8Array(offset + payload.length);
  out.set(new TextEncoder().encode("BSAR"), 0);
  const view = new DataView(out.buffer);
  view.setUint16(4, 1, true);
  view.setUint32(8, offset - 12, true);
  out.fill(0x20, 12, offset);
  out.set(new TextEncoder().encode(json), 12);
  out.set(payload, offset);
  return out;
}
