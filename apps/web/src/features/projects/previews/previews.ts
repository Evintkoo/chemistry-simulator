// Real engine states for the gallery: a hot gas (bmat, 256 atoms, density 0.1, T 2.5), a Monte Carlo liquid and the last
// SCF density of water and methane (the recorded live frames of fixtures/analytic/live), and the stored density of an H2 run.
import { decodeLive } from "@bstudio/web-client";
import type { StageData } from "@bstudio/ui-science";
import gas from "./gas.bin?url&no-inline";
import h2 from "./h2.bin?url&no-inline";
import liquid from "./liquid.bin?url&no-inline";
import methane from "./methane.bin?url&no-inline";
import water from "./water.bin?url&no-inline";

/** By example id. An example without a frame shows its starting structure. */
export const FRAMES: Readonly<Record<string, string>> = { "lj-gas": gas, "lj-mc": liquid, water, methane, h2 };

/** Null when the file cannot be read; the card then keeps the starting structure. */
export async function loadPreview(url: string): Promise<StageData | null> {
  const response = await fetch(url).catch(() => null);
  if (!response?.ok) return null;
  const frame = decodeLive(new Uint8Array(await response.arrayBuffer()));
  return frame.ok ? { kind: "frame", frame: frame.value } : null;
}
