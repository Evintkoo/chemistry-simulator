/** Builds L2 frames for tests. */
export function liveFrame(header: object, arrays: readonly Float32Array[]): Uint8Array {
  const text = new TextEncoder().encode(JSON.stringify(header));
  const padded = Math.ceil((12 + text.length) / 8) * 8 - 12;
  const bytes = new Uint8Array(12 + padded + arrays.reduce((sum, a) => sum + a.byteLength, 0)).fill(32, 12, 12 + padded);
  const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode("BSLV"));
  view.setUint32(4, 1, true);
  view.setUint32(8, padded, true);
  bytes.set(text, 12);
  let at = 12 + padded;
  for (const array of arrays) {
    bytes.set(new Uint8Array(array.buffer, array.byteOffset, array.byteLength), at);
    at += array.byteLength;
  }
  return bytes;
}

export const atomsHeader = (seq: number) => ({
  seq, kind: "atoms", action: "md", step: seq * 10, total: 100, values: { temperature: 1 }, cell: [2, 2, 2],
  scalar_name: "speed", arrays: [{ name: "positions", shape: [2, 3] }, { name: "scalar", shape: [2] }],
});

export const atomsFrame = (seq: number) =>
  liveFrame(atomsHeader(seq), [Float32Array.of(0, 0, 0, 1, 1, 1), Float32Array.of(0.5, 1.5)]);

/** The bytes as they travel: u32 length, then the frame. Null is a heartbeat. */
export function message(frame: Uint8Array | null): Uint8Array {
  const bytes = new Uint8Array(4 + (frame?.length ?? 0));
  new DataView(bytes.buffer).setUint32(0, frame?.length ?? 0, true);
  if (frame !== null) bytes.set(frame, 4);
  return bytes;
}

/** The message that says the run is final (LIVE_END). */
export const endMessage = (): Uint8Array => Uint8Array.of(255, 255, 255, 255);

/** The control state in force, as it travels in the live stream. */
export const controlMessage = (state: object): Uint8Array => message(new TextEncoder().encode(JSON.stringify(state)));
