// What compared runs are called and what is said about how they differ. No ids on screen.
import type { ComparisonResponse } from "@bstudio/contracts";
import { unitText } from "../../../app/units.ts";
import { settling, summaryLabel } from "../../results/model/summary.ts";

export const letterOf = (index: number): string => String.fromCharCode(65 + index);

const WORDS: Record<string, string> = {
  "/initial_temperature": "Starting temperature", "/sampler/temperature": "Temperature", "/sampler/dt": "Time step",
  "/sampler/steps": "Steps", "/sampler/kind": "Method", "/seed": "Seed", "/basis/name": "Detail", atoms: "Atoms", elements: "Elements", molecule: "Molecule", bond: "Bond length",
  density: "Density", charge: "Charge", multiplicity: "Spin multiplicity", start: "Start", "/action": "Method",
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
  const plain = differences.filter((d) => d.path !== "/seed" && d.path !== "start" && d.values.every((v) => typeof v !== "object"));
  return Array.from({ length: count }, (_, i) =>
    [letterOf(i), ...plain.slice(0, 2).map((d) => `${settingWords(d.path).toLowerCase()} ${shownValue(d.values[i])}`)].join(" · "));
}

type Config = Readonly<Record<string, unknown>>;
type Atom = { readonly z: number; readonly xyz_bohr: readonly number[] };
type Structure = {
  readonly cell?: readonly number[]; readonly charge?: number; readonly multiplicity?: number; readonly provenance?: unknown;
  readonly schema?: unknown; readonly atoms?: readonly Atom[] | { readonly ids?: readonly unknown[]; readonly species?: readonly string[] };
};
type Differences = ComparisonResponse["differences"];

/** The same text for the same content, whatever order the keys were stored in. */
export const canonical = (value: unknown): string => JSON.stringify(value, (_, v: unknown) =>
  (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => x.localeCompare(y))) : v));

const BOHR_IN_ANGSTROM = 0.529177210903;
const SYMBOLS = ["", "H", "He", "Li", "Be", "B", "C", "N", "O", "F", "Ne"];
const FORMULAS: Record<string, string> = { "1,1": "H₂", "1,1,8": "H₂O", "1,1,1,7": "NH₃", "1,1,1,1,6": "CH₄", "1,9": "HF" };
const rounded = (n: number) => String(Number(n.toPrecision(4)));

function formula(atoms: readonly Atom[]): string {
  const zs = atoms.map((a) => a.z).sort((a, b) => a - b);
  return FORMULAS[zs.join(",")] ?? [...new Set(zs)].map((z) => {
    const n = zs.filter((x) => x === z).length;
    return `${SYMBOLS[z] ?? `Z${z}`}${n > 1 ? String(n).replace(/\d/g, (d) => "₀₁₂₃₄₅₆₇₈₉"[Number(d)]!) : ""}`;
  }).join("");
}

const molecule = (s: Structure): readonly Atom[] | null => (Array.isArray(s.atoms) ? (s.atoms as readonly Atom[]) : null);
const box = (s: Structure) => (Array.isArray(s.atoms) ? null : (s.atoms as { ids?: readonly unknown[]; species?: readonly string[] } | undefined) ?? null);
const atomCount = (s: Structure) => molecule(s)?.length ?? box(s)?.ids?.length;

/** One row if every run has a value and they are not all the same. */
function row(path: string, values: readonly unknown[]): Differences {
  return values.every((v) => v !== undefined) && new Set(values.map(canonical)).size > 1 ? [{ path, values: [...values] }] : [];
}

function atomDifferences(all: readonly Structure[]): Differences {
  const molecules = all.map(molecule);
  const two = molecules.every((m) => m?.length === 2) && new Set(molecules.map((m) => formula(m!))).size === 1;
  const found = [
    ...row("atoms", all.map(atomCount)),
    ...row("elements", all.map((s) => {
      const species = box(s)?.species;
      return species ? [...new Set(species)].sort().join(", ") : undefined;
    })),
    ...row("molecule", molecules.map((m) => (m ? formula(m) : undefined))),
    ...row("bond", two ? molecules.map((m) => {
      const [a, b] = m as readonly [Atom, Atom];
      return `${rounded(Math.hypot(...a.xyz_bohr.map((x, i) => x - b.xyz_bohr[i]!)) * BOHR_IN_ANGSTROM)} Å`;
    }) : [undefined]),
    ...row("density", all.map((s) => {
      const atoms = atomCount(s);
      return s.cell && atoms ? rounded(atoms / s.cell.reduce((v, x) => v * x, 1)) : undefined;
    })),
    ...row("charge", all.map((s) => s.charge)),
    ...row("multiplicity", all.map((s) => s.multiplicity)),
  ];
  const whole = all.map(({ provenance: _, schema: __, ...rest }) => canonical(rest));
  return found.length > 0 || new Set(whole).size === 1 ? found
    : [{ path: "start", values: all.map(() => "Different starting positions") }];
}

// What the server compares itself, and what only says which files a run read.
const COMPARED = new Set(["schema_version", "edition", "units", "structure", "inputs", "model", "basis", "method", "seed", "initial_temperature", "sampler"]);

function settingDifferences(configs: readonly Config[]): Differences {
  const keys = [...new Set(configs.flatMap((c) => Object.keys(c)))].filter((k) => !COMPARED.has(k)).sort();
  return keys.flatMap((key) => {
    const parts = configs.map((c) => c[key]);
    if (!parts.every((p) => p && typeof p === "object" && !Array.isArray(p))) return row(`/${key}`, parts.map((p) => p ?? "not set"));
    const inner = [...new Set(parts.flatMap((p) => Object.keys(p as object)))].sort();
    return inner.flatMap((k) => row(`/${key}/${k}`, parts.map((p) => (p as Config)[k] ?? "not set")));
  });
}

/** The server's differences, with what it does not compare read from the runs' configs: the atoms, the basis by name
 *  and the remaining settings. With a config missing only the server's are known: the caller must not say "identical". */
export function allDifferences(server: Differences, configs: readonly (object | undefined)[]): Differences {
  const known = server.filter((d) => d.path !== "/basis/sha256");
  if (!configs.every((c): c is object => c !== undefined)) return known;
  const all = configs as readonly Config[];
  return [
    ...atomDifferences(all.map((c) => (c.structure ?? {}) as Structure)),
    ...row("/basis/name", all.map((c) => (c.basis as { name?: string } | undefined)?.name?.toUpperCase())),
    ...known,
    ...settingDifferences(all),
  ];
}

export type ResultRow = {
  readonly name: string; readonly label: string; readonly unit: string; readonly values: readonly (number | null)[];
  /** The standard error of each run's mean, where one was stored. */
  readonly errors: readonly (number | null)[];
  /** Whether that run's mean rests on too few blocks to be relied on. */
  readonly settling: readonly boolean[];
  /** Shown before "All numbers". */
  readonly key: boolean;
  /** Second minus first, for exactly two runs. */
  readonly difference: number | null;
};

const KEY = ["potential_mean", "temperature_mean", "pressure_mean", "nve_max_energy_dev_over_max_e0_k0"];
const STATISTIC = /_(tau_int|blocks)$/;

export function keyRows(c: ComparisonResponse): ResultRow[] {
  const all = [...new Set(c.series.flatMap((s) => Object.keys(s.summary)))];
  // A standard error stands beside its mean, not on a row of its own.
  const names = all.filter((n) => !(n.endsWith("_stderr") && all.includes(`${n.slice(0, -7)}_mean`)))
    .sort((a, b) => (KEY.includes(a) ? KEY.indexOf(a) : KEY.length) - (KEY.includes(b) ? KEY.indexOf(b) : KEY.length));
  // A run of another kind has none of those four: then its first results lead.
  const lead = names.some((n) => KEY.includes(n)) ? names.filter((n) => KEY.includes(n)) : names.filter((n) => !STATISTIC.test(n)).slice(0, KEY.length);
  return names.map((name) => {
    const values = c.series.map((s) => s.summary[name]?.value ?? null);
    const [first, second] = values;
    return {
      name, label: summaryLabel(name), values, key: lead.includes(name),
      errors: c.series.map((s) => (name.endsWith("_mean") ? s.summary[`${name.slice(0, -5)}_stderr`]?.value ?? null : null)),
      settling: c.series.map((s) => settling(name, (key) => s.summary[key]?.value)),
      unit: unitText(c.series.map((s) => s.summary[name]?.units).find((u) => u !== undefined) ?? ""),
      difference: values.length === 2 && first != null && second != null ? second - first : null,
    };
  });
}
