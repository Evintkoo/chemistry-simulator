import type { ArtifactInfo } from "@bstudio/contracts";

export function artifact(patch: Partial<ArtifactInfo> = {}): ArtifactInfo {
  return {
    id: "f1", attemptId: "a1", name: "positions.bsar", kind: "trajectory", sha256: "0".repeat(64), bytes: 288,
    dtype: "f64", shape: [4, 3, 3], units: "sigma", validity: "accepted", ...patch,
  };
}

/** Little-endian f64 bytes of 0, 1, 2, ... */
export function counting(length: number): Uint8Array {
  const bytes = new Uint8Array(length * 8);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < length; i += 1) view.setFloat64(8 * i, i, true);
  return bytes;
}

export const headers = (offset: number) => ({ "x-bsim-dtype": "f64", "x-bsim-offset": String(offset) });
