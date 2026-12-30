// "What you are seeing", in plain words: the method always, a statement about the run only when its data shows it.
import type { History } from "./liveData.ts";

const percent = (share: number) => `${Number((share * 100).toPrecision(1))}%`;

/** Only molecular dynamics conserves a total energy; null for everything else. */
export function driftWords(history: History): string | null {
  if (history.frames[0]?.action !== "md") return null;
  const totals = history.frames.flatMap((f) => (f.values.total === undefined ? [] : [f.values.total]));
  if (totals.length < 2) return null;
  const first = totals[0]!;
  // Measured against the larger of the two energies at the start, as the stored drift of a run is.
  const scale = Math.max(Math.abs(first), history.frames[0]!.values.kinetic ?? 0, Number.MIN_VALUE);
  const drift = Math.max(...totals.map((v) => Math.abs(v - first))) / scale;
  return drift < 0.01
    ? `Total energy has stayed within ${percent(Math.max(drift, 0.000001))} of its first value, as it should: nothing adds or removes energy.`
    : `Total energy has moved ${percent(drift)} from its first value. A correct run keeps it level: try a shorter time step.`;
}

const METHOD: Record<string, string> = {
  md: "Each ball is an atom, colored by how fast it moves. The atoms attract and repel each other, and the computer moves them a small time step at a time. Energy of motion and energy of position trade back and forth.",
  mc: "Each ball is an atom. Instead of following time, the computer tries random moves and keeps those that a material at this temperature would make, so it samples typical arrangements.",
  relax: "Each ball is an atom, colored by the force on it. The computer nudges the atoms downhill in energy until almost no force is left.",
  scf: "The surfaces enclose where the electrons are likely to be. Each iteration recomputes the electrons in the field of the last guess, until the answer no longer changes.",
};

export function seeing(action: string, history: History): string {
  const method = METHOD[action] ?? "";
  const first = history.frames[0]?.values;
  const last = history.frames.at(-1)?.values;
  if (action === "scf" && last?.delta_e !== undefined && Math.abs(last.delta_e) < 1e-7) return `${method} The energy has stopped changing.`;
  const from = first?.max_force;
  const to = last?.max_force;
  if (action === "relax" && from !== undefined && to !== undefined && to < from) {
    return `${method} The largest force has fallen from ${Number(from.toPrecision(2))} to ${Number(to.toPrecision(2))}.`;
  }
  return method;
}
