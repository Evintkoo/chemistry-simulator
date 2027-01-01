// Every URL search parameter is validated here (FR-12). Unknown keys and bad values are dropped.
import type { AttemptState, Edition } from "@bstudio/contracts";
import type { EditionModule } from "./editionRegistry.ts";

type Query = Record<string, unknown>;
type Extras = Record<string, string | number | boolean>;
export type RunSearch = { view?: string; frame?: number };
export type JobsSearch = { state?: AttemptState; edition?: Edition; cursor?: string };
export type ProjectsSearch = { q: string; archived: boolean; deleted: boolean; cursor?: string };
export type CompareSearch = { runs?: string[] };
/** My simulations: the list of simulations, or with `view: "runs"` the list of runs and its filters. */
export type SimulationsSearch = JobsSearch & {
  view?: "runs";
  q?: string;
  show?: "archived" | "deleted";
  kind?: Edition;
  only?: "running" | "problems";
};

export const ATTEMPT_STATES: readonly AttemptState[] = ["queued", "starting", "running", "cancelling", "finalizing",
  "succeeded", "failed", "cancelled", "interrupted", "nonconverged"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_COMPARED_RUNS = 16;

const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const flag = (v: unknown): boolean => v === true || v === "true";

// No defaults in what these return: the router writes it into the address, which would move the page after it is up.
export function parseRunSearch(q: Query): RunSearch {
  const view = text(q.view);
  const frame = typeof q.frame === "number" || text(q.frame) !== null ? Number(q.frame) : 0;
  return { ...(view === null ? {} : { view }), ...(Number.isSafeInteger(frame) && frame > 0 ? { frame } : {}) };
}

export function parseJobsSearch(q: Query): JobsSearch {
  const out: JobsSearch = {};
  const state = ATTEMPT_STATES.find((s) => s === q.state);
  if (state) out.state = state;
  if (q.edition === "materials" || q.edition === "quantum") out.edition = q.edition;
  const cursor = text(q.cursor);
  if (cursor !== null) out.cursor = cursor;
  return out;
}

export function parseProjectsSearch(q: Query): ProjectsSearch {
  const out: ProjectsSearch = { q: typeof q.q === "string" ? q.q : "", archived: flag(q.archived), deleted: flag(q.deleted) };
  const cursor = text(q.cursor);
  if (cursor !== null) out.cursor = cursor;
  return out;
}

export function parseSimulationsSearch(q: Query): SimulationsSearch {
  if (q.view === "runs") return { view: "runs", ...parseJobsSearch(q) };
  const out: SimulationsSearch = {};
  if (typeof q.q === "string" && q.q !== "") out.q = q.q;
  if (q.show === "archived" || q.show === "deleted") out.show = q.show;
  if (q.kind === "materials" || q.kind === "quantum") out.kind = q.kind;
  if (q.only === "running" || q.only === "problems") out.only = q.only;
  const cursor = text(q.cursor);
  if (cursor !== null) out.cursor = cursor;
  return out;
}

export function parseCompareSearch(q: Query): CompareSearch {
  const raw: unknown[] = Array.isArray(q.runs) ? q.runs : [q.runs];
  const ids = raw.filter((v): v is string => typeof v === "string" && UUID.test(v));
  return ids.length === 0 ? {} : { runs: [...new Set(ids)].slice(0, MAX_COMPARED_RUNS) };
}

type Modules = ReadonlyMap<Edition, EditionModule>;

// Editions add their own parameters; the shared keys always win.
export function parseRunRouteSearch(q: Query, modules: Modules): RunSearch & Extras {
  const extras: Extras = Object.assign({}, ...[...modules.values()].map((m) => m.parseRunExtras(q)));
  // `study` asks the run page to open its study sheet, as a question on Home does.
  const study: Extras = q.study === "temperature" || q.study === "bond" ? { study: q.study } : {};
  return { ...extras, ...study, ...parseRunSearch(q) };
}

export function parseCompareRouteSearch(q: Query, modules: Modules): CompareSearch & Extras {
  const extras: Extras = Object.assign({}, ...[...modules.values()].map((m) => m.parseCompareExtras(q)));
  // `runs` is a list, which Extras cannot express; the cast only widens the intersection for that one key.
  return { ...extras, ...parseCompareSearch(q) } as CompareSearch & Extras;
}
