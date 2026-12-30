// What the live stream's frames say in numbers: the overlay tiles and the history the live charts draw. Pure.
// Frame positions and densities are not kept here; only the stage needs them.
import type { SeriesTable } from "@bstudio/contracts";

export type FrameFacts = {
  readonly seq: number;
  readonly kind: "atoms" | "density";
  readonly action: string;
  readonly step: number;
  readonly total: number | null;
  readonly time?: number;
  readonly values: Readonly<Record<string, number>>;
};

const QUANTITIES: Record<string, { label: string; unit: string }> = {
  temperature: { label: "Temperature", unit: "ε/kB" },
  total: { label: "Total energy", unit: "ε" },
  potential: { label: "Potential energy", unit: "ε" },
  kinetic: { label: "Kinetic energy", unit: "ε" },
  pressure: { label: "Pressure", unit: "ε/σ³" },
  acceptance: { label: "Moves accepted", unit: "" },
  max_force: { label: "Largest force", unit: "ε/σ" },
  e_total: { label: "Total energy", unit: "hartree" },
  delta_e: { label: "Change from the last", unit: "hartree" },
  residual: { label: "Residual", unit: "" },
};

const STEP_NAME: Record<string, string> = { md: "Step", mc: "Sweep", relax: "Step", scf: "Iteration" };

const SHOWN: Record<string, readonly string[]> = {
  md: ["temperature", "total"],
  mc: ["temperature", "potential", "acceptance"],
  relax: ["potential", "max_force"],
  scf: ["e_total", "delta_e", "residual"],
};

export type Tile = { readonly id: string; readonly label: string; readonly value: number; readonly unit: string };

export function tiles(frame: FrameFacts): Tile[] {
  const step: Tile = { id: "step", label: STEP_NAME[frame.action] ?? "Step", value: frame.step,
    unit: frame.action === "scf" || frame.total === null ? "" : `of ${frame.total}` };
  const time: Tile[] = frame.action === "md" && frame.time !== undefined
    ? [{ id: "time", label: "Time", value: frame.time, unit: "τ" }] : [];
  const values = (SHOWN[frame.action] ?? []).flatMap((id): Tile[] => {
    const value = frame.values[id];
    return value === undefined ? [] : [{ id, value, ...QUANTITIES[id]! }];
  });
  return [step, ...time, ...values];
}

/** What a run without a live picture can still say: how far it is. */
export function progressTiles(action: string, progress: { step: number; total: number | null } | null): Tile[] {
  if (progress === null) return [];
  return [{ id: "step", label: STEP_NAME[action] ?? "Step", value: progress.step, unit: progress.total === null ? "" : `of ${progress.total}` }];
}

export type History = { readonly seq: number; readonly frames: readonly FrameFacts[] };
export const emptyHistory: History = { seq: 0, frames: [] };
const MOST = 600;

export function appendFrame(history: History, frame: FrameFacts): History {
  const last = history.frames.at(-1);
  if (frame.seq === history.seq && last?.step === frame.step) return history;
  // A step that goes back is another run of the same attempt's stream: its curve starts over.
  if (last !== undefined && frame.step < last.step) return { seq: frame.seq, frames: [frame] };
  let frames = [...history.frames, frame];
  // Half the older points are dropped, so the curve keeps its whole range.
  if (frames.length > MOST) frames = frames.filter((_, i) => i % 2 === 0 || i === frames.length - 1);
  return { seq: frame.seq, frames };
}

export function historyTable(history: History, ids: readonly string[]): SeriesTable {
  const scf = history.frames[0]?.action === "scf";
  return {
    x: { id: "step", label: scf ? "Iteration" : "Step", unit: "", values: history.frames.map((f) => f.step) },
    y: ids.map((id) => ({ id, ...QUANTITIES[id]!, values: history.frames.map((f) => f.values[id] ?? null) })),
  };
}
