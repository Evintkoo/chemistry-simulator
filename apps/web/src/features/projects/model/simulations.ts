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

/** "Molecular dynamics · 256 atoms · T 1.4", from what is known so far. */
export function setupLine(detail: ProjectDetail | undefined, config: Readonly<Record<string, unknown>> | undefined): string {
  if (detail === undefined) return "";
  const recipe = detail.recipes.at(-1);
  const atoms = detail.structures.at(-1)?.atomCount;
  const temperature = config?.initial_temperature;
  const basis = (config?.basis as { name?: unknown } | undefined)?.name;
  return [
    recipe ? actionWords(typeof config?.action === "string" ? config.action : recipe.action) : "Not run yet",
    atoms === undefined ? null : `${atoms} ${atoms === 1 ? "atom" : "atoms"}`,
    typeof temperature === "number" ? `T ${temperature}` : null,
    typeof basis === "string" ? basis.toUpperCase() : null,
  ].filter(Boolean).join(" · ");
}

/** `base`, or the first of "base 2", "base 3" … that is not taken. */
export function freeName(base: string, taken: readonly string[]): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; ; n += 1) if (!used.has(`${base} ${n}`)) return `${base} ${n}`;
}
