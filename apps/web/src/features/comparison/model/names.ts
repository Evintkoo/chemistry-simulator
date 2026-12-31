// What compared runs are called and what is said about how they differ. No ids on screen.
import type { ComparisonResponse } from "@bstudio/contracts";
import { unitText } from "../../../app/units.ts";
import { summaryLabel } from "../../results/model/summary.ts";

export const letterOf = (index: number): string => String.fromCharCode(65 + index);

const WORDS: Record<string, string> = {
  "/initial_temperature": "Temperature", "/sampler/temperature": "Target temperature", "/sampler/dt": "Time step",
  "/sampler/steps": "Steps", "/sampler/kind": "Method", "/seed": "Seed", "/basis/name": "Detail", atoms: "Atoms",
};

export function settingWords(path: string): string {
  const known = WORDS[path];
  if (known) return known;
  const last = path.split("/").filter(Boolean).at(-1)?.replace(/_/g, " ") ?? path;
  return last.charAt(0).toUpperCase() + last.slice(1);
}

export function shownValue(value: unknown): string {
  if (value === undefined || value === null) return "not set";
  return typeof value === "object" ? "differs" : String(value);
}

/** "A · time step 0.002": the letter and at most two of the plain values that set the run apart. */
export function runNames(count: number, differences: ComparisonResponse["differences"]): string[] {
  const plain = differences.filter((d) => d.path !== "/seed" && d.values.every((v) => typeof v !== "object"));
  return Array.from({ length: count }, (_, i) =>
    [letterOf(i), ...plain.slice(0, 2).map((d) => `${settingWords(d.path).toLowerCase()} ${shownValue(d.values[i])}`)].join(" · "));
}

type Config = { readonly structure?: unknown; readonly basis?: unknown };

function atomsOf(config: Config): number | undefined {
  const atoms = (config.structure as { atoms?: unknown } | undefined)?.atoms;
  return Array.isArray(atoms) ? atoms.length : (atoms as { ids?: readonly unknown[] } | undefined)?.ids?.length;
}

/** The server's differences, with what it does not compare read from the runs' configs: atoms, and the basis by name. */
export function allDifferences(server: ComparisonResponse["differences"],
  configs: readonly (Config | undefined)[]): ComparisonResponse["differences"] {
  const read = (path: string, of: (c: Config) => unknown): ComparisonResponse["differences"] => {
    const values = configs.map((c) => (c ? of(c) : undefined));
    return values.every((v) => v !== undefined) && new Set(values).size > 1 ? [{ path, values }] : [];
  };
  return [
    ...read("atoms", atomsOf),
    ...read("/basis/name", (c) => (c.basis as { name?: string } | undefined)?.name?.toUpperCase()),
    ...server.filter((d) => d.path !== "/basis/sha256"),
  ];
}

export type ResultRow = {
  readonly name: string; readonly label: string; readonly unit: string; readonly values: readonly (number | null)[];
  /** Second minus first, for exactly two runs. */
  readonly difference: number | null;
};

export function keyRows(c: ComparisonResponse): ResultRow[] {
  const names = [...new Set(c.series.flatMap((s) => Object.keys(s.summary)))];
  return names.map((name) => {
    const values = c.series.map((s) => s.summary[name]?.value ?? null);
    const [first, second] = values;
    return {
      name, label: summaryLabel(name), values,
      unit: unitText(c.series.map((s) => s.summary[name]?.units).find((u) => u !== undefined) ?? ""),
      difference: values.length === 2 && first != null && second != null ? second - first : null,
    };
  });
}
