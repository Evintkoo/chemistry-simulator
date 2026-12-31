// What a row of My simulations says: its day, its setup in one line and whether it needs attention.
import type { AttemptSnapshot, ProjectDetail } from "@bstudio/contracts";
import { actionWords } from "./runWords.ts";

export type Day = "Today" | "Yesterday" | "Earlier";
export const DAYS: readonly Day[] = ["Today", "Yesterday", "Earlier"];

export function dayOf(iso: string, now: Date): Day {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const at = new Date(iso).getTime();
  if (at >= start) return "Today";
  return at >= new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime() ? "Yesterday" : "Earlier";
}

const RUNNING = new Set(["queued", "starting", "running", "cancelling", "finalizing"]);

export const isRunning = (a: AttemptSnapshot | undefined): boolean => a !== undefined && RUNNING.has(a.state);

export const isProblem = (a: AttemptSnapshot | undefined): boolean =>
  a !== undefined &&
  (a.state === "failed" || a.state === "interrupted" || a.state === "nonconverged" ||
    a.validity === "partial");

type Atoms = { readonly atoms?: readonly unknown[] | { readonly ids?: readonly unknown[] } };

function atomCount(structure: unknown): number | undefined {
  const atoms = (structure as Atoms | undefined)?.atoms;
  return atoms === undefined ? undefined : Array.isArray(atoms) ? atoms.length : (atoms as { ids?: readonly unknown[] }).ids?.length;
}

/** "Molecular dynamics · 256 atoms · T 1.4": from a run's configuration, or from the simulation while it has no run. */
export function setupLine(detail: ProjectDetail | undefined, config: Readonly<Record<string, unknown>> | undefined): string {
  if (detail === undefined && config === undefined) return "";
  const action = typeof config?.action === "string" ? config.action : detail?.recipes.at(-1)?.action;
  const atoms = atomCount(config?.structure) ?? detail?.structures.at(-1)?.atomCount;
  // Only Monte Carlo holds a temperature; elsewhere the number is where the run starts and it drifts from there.
  const held = (config?.sampler as { temperature?: unknown } | undefined)?.temperature;
  const start = config?.initial_temperature;
  const temperature = typeof held === "number" ? `T ${held}` : typeof start === "number" ? `starts at T ${start}` : null;
  const basis = (config?.basis as { name?: unknown } | undefined)?.name;
  return [
    action === undefined ? "Not run yet" : actionWords(action),
    atoms === undefined ? null : `${atoms} ${atoms === 1 ? "atom" : "atoms"}`,
    temperature,
    typeof basis === "string" ? basis.toUpperCase() : null,
  ].filter(Boolean).join(" · ");
}

/** The time of day is enough under "Today" and "Yesterday". */
export const timeWords = (iso: string): string => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

/** `base`, or the first of "base 2", "base 3" … that is not taken. */
export function freeName(base: string, taken: readonly string[]): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; ; n += 1) if (!used.has(`${base} ${n}`)) return `${base} ${n}`;
}
