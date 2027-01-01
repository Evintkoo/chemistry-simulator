// The fields view: which field attempt is shown, what is read for it and how a new one is submitted.
import type {
  ArtifactInfo, ArtifactListResponse, AttemptSnapshot, CapabilitiesResponse, JobListResponse, JobResponse, ProjectDetail,
  RecipeRevision,
} from "@bstudio/contracts";
import type { Grid, MeshRequest } from "@bstudio/ui-science";
import type { ApiError, Connectivity } from "@bstudio/web-client";
import { gateAction, type Gate } from "../../../app/editionKit.ts";
import type { Flow, Reply } from "../../../app/flow.ts";
import type { ViewState } from "./result.ts";
import { BOHR_IN_ANGSTROM, elements, type Vec3 } from "./elements.ts";
import { fieldRecipeInput, type FieldQuantity } from "./fieldRecipe.ts";
import { orbitalRows } from "./orbitals.ts";
import { AXIS_NAMES, clampView, type Axis } from "./slices.ts";

export type FieldSearch = { field?: string; iso?: number; axis?: Axis; slice?: number; orbital?: number };
export type Nucleus = { id: number; z: number; xyz_bohr: [number, number, number] };
export type OrbitalRow = ReturnType<typeof orbitalRows>[number];
export type ScfSource = { nuclei: Vec3[]; orbitals: OrbitalRow[] };
export type FieldData = {
  quantity: FieldQuantity; orbital: number; grid: Grid; values: Float64Array; units: string; integralUnits: string;
  integral: number; min: number; max: number; nuclei: Nucleus[]; basis: { name: string; version: string }; method: string;
  limitations: readonly string[];
};
export type FieldResult = { attempt: AttemptSnapshot; data: FieldData | null };
export type FieldOptions = { quantity: FieldQuantity; orbital: number; grid: Grid };

export const DEFAULT_ISO: Record<FieldQuantity, number> = { density: 0.02, orbital: 0.05 };
const NONTERMINAL = ["queued", "starting", "running", "cancelling", "finalizing"];

/** A field run shows itself; an SCF run shows the field named in the URL. */
export function fieldIdOf(run: AttemptSnapshot, search: FieldSearch): string | null {
  return run.action === "field" ? run.id : (search.field ?? null);
}

const broken = (message: string): ApiError =>
  ({ code: "integrity", status: null, traceId: null, message, recoverable: false, issues: [] });

const failure = (replies: readonly Reply[]) => {
  const r = replies.find((x) => !x.ok);
  return r && !r.ok ? r.error : null;
};
const value = <T>(r: Reply): T => (r as { ok: true; value: T }).value;

type Summary = Record<string, { value: number; units: string }>;
type Config = Record<string, unknown> & { structure: { atoms: Nucleus[] } };

const artifact = (list: ArtifactListResponse, name: string): ArtifactInfo | undefined =>
  list.artifacts.find((a) => a.name === name);

/** The orbital table of the SCF run a field starts from; `null` when the run offers none. */
export function sourceFlow(run: AttemptSnapshot): Flow<ScfSource | null> {
  return (replies) => {
    if (run.action !== "scf" || run.state !== "succeeded") return { done: null };
    const error = failure(replies);
    if (error) return { error };
    if (replies.length === 0) return { effect: { call: "listArtifacts", args: [run.id] } };
    const list = value<ArtifactListResponse>(replies[0]!);
    const energies = artifact(list, "orbital_energies.bsar");
    const nOcc = (list.manifest?.summary as Summary | undefined)?.n_occupied?.value;
    if (!energies?.shape || nOcc === undefined) return { error: broken("the run has no orbital energies") };
    if (replies.length === 1) return { effect: { call: "rows", args: [energies, 0, energies.shape[0]] } };
    return {
      done: {
        nuclei: (list.config as Config).structure.atoms.map((a) => a.xyz_bohr),
        orbitals: orbitalRows(value<Float64Array>(replies[1]!), nOcc),
      },
    };
  };
}

/** The field attempt and, once it succeeded, its values and grid. */
export function fieldFlow(fieldId: string): Flow<FieldResult> {
  return (replies) => {
    const error = failure(replies);
    if (error) return { error };
    if (replies.length === 0) return { effect: { call: "getAttempt", args: [fieldId] } };
    const attempt = value<AttemptSnapshot>(replies[0]!);
    if (attempt.state !== "succeeded") return { done: { attempt, data: null } };
    if (replies.length === 1) return { effect: { call: "listArtifacts", args: [fieldId] } };
    const list = value<ArtifactListResponse>(replies[1]!);
    const field = artifact(list, "field.bsar");
    const summary = list.manifest?.summary as Summary | undefined;
    const { grid_integral: integral, min, max } = summary ?? {};
    if (!field?.shape || field.units === null || !list.manifest || !integral || !min || !max) {
      return { error: broken("the run has no field") };
    }
    if (replies.length === 2) return { effect: { call: "rows", args: [field, 0, field.shape[0]] } };
    const config = list.config as Config & {
      quantity: FieldQuantity; orbital_index: number; grid: Grid; basis: { name: string; version: string }; method: string;
    };
    return {
      done: {
        attempt,
        data: {
          quantity: config.quantity,
          orbital: config.orbital_index + 1,
          grid: config.grid,
          values: value<Float64Array>(replies[2]!),
          units: field.units,
          integralUnits: integral.units,
          integral: integral.value,
          min: min.value,
          max: max.value,
          nuclei: config.structure.atoms,
          basis: { name: config.basis.name, version: config.basis.version },
          method: config.method,
          limitations: list.manifest.limitations,
        },
      },
    };
  };
}

/** How often to ask again: only while the field job is not finished. */
export function fieldPoll(r: { ok: boolean; value?: FieldResult } | undefined): number | false {
  return r?.value && NONTERMINAL.includes(r.value.attempt.state) ? 1000 : false;
}

/** Recipe and job of a new field on a finished SCF run; done is the field attempt's id. */
export function submitFieldFlow(run: AttemptSnapshot, options: FieldOptions, idempotencyKey: string): Flow<string> {
  return (replies) => {
    const error = failure(replies);
    if (error) return { error };
    if (replies.length === 0) return { effect: { call: "listArtifacts", args: [run.id] } };
    if (replies.length === 1) return { effect: { call: "getProject", args: [run.projectId] } };
    const recipe = value<ProjectDetail>(replies[1]!).recipes.find((r) => r.id === run.recipeId);
    if (!recipe) return { error: broken("the recipe of this run is not in its project") };
    if (replies.length === 2) {
      const config = value<ArtifactListResponse>(replies[0]!).config;
      return { effect: { call: "createRecipe", args: [run.projectId, fieldRecipeInput(config, recipe.structureId, run.id, options)] } };
    }
    if (replies.length === 3) {
      const body = { recipeId: value<RecipeRevision>(replies[2]!).id };
      return { effect: { call: "submitJob", args: [run.projectId, body, { idempotencyKey }] } };
    }
    return { done: value<JobResponse>(replies[3]!).attempt.id };
  };
}

const NOT_ACCEPTED = "Fields need a converged, accepted SCF run";

export function fieldGate(run: AttemptSnapshot, caps: CapabilitiesResponse | undefined, net: Connectivity): Gate {
  if (run.state !== "succeeded" || run.validity !== "accepted") {
    return { enabled: false, reason: NOT_ACCEPTED };
  }
  return caps ? gateAction(caps, "quantum", "field", net) : { enabled: false, reason: "Server not reachable" };
}

export function meshRequest(data: FieldData, iso: number): MeshRequest {
  return { kind: data.quantity === "density" ? "isosurface" : "signed", field: data.values, grid: data.grid, iso };
}

export type FieldViewState = { iso: number; axis: Axis; slice: number };

export function viewOf(search: FieldSearch, data: Pick<FieldData, "quantity" | "grid">): FieldViewState {
  const axis = search.axis ?? 2;
  return {
    iso: search.iso ?? DEFAULT_ISO[data.quantity],
    axis,
    slice: clampView(search, data.grid.shape, axis, 1).slice,
  };
}

export function atomsOf(nuclei: readonly Nucleus[]) {
  return nuclei.map((a) => {
    const element = elements.find((e) => e.z === a.z);
    return {
      id: a.id,
      position: a.xyz_bohr,
      species: element?.symbol ?? String(a.z),
      colorIndex: a.z,
      radius: (element?.covalentRadiusBohr ?? 1 / BOHR_IN_ANGSTROM) / 2,
    };
  });
}

/** The shown field: its load state, the view of it and the surface it needs. */
export function fieldPanel(fieldId: string | null, state: ViewState<FieldResult>, search: FieldSearch) {
  const data = fieldId !== null && state.state === "ready" ? state.value.data : null;
  const view = data ? viewOf(search, data) : null;
  return {
    id: fieldId,
    field: fieldId === null ? null : state,
    view,
    iso: view?.iso ?? 0,
    request: data && view ? meshRequest(data, view.iso) : null,
  };
}

export type SourceActions = {
  busy: boolean; error: ApiError | null; onReload(): void; onSubmit(options: FieldOptions): void;
};

/** The "New field" form of an SCF run, or the reason there is none. */
export function sourcePanel(
  run: AttemptSnapshot,
  source: ViewState<ScfSource | null>,
  caps: CapabilitiesResponse | undefined,
  net: Connectivity,
  search: FieldSearch,
  actions: SourceActions,
) {
  if (run.action !== "scf") return { error: null, form: null, blocked: null };
  const gate = fieldGate(run, caps, net);
  if (run.state !== "succeeded" || run.validity !== "accepted") return { error: null, form: null, blocked: NOT_ACCEPTED };
  if (source.state === "error") return { error: source.error, form: null, blocked: null };
  if (source.state === "loading" || source.value === null) return { error: null, form: null, blocked: null };
  return { error: null, form: { ...source.value, orbital: search.orbital, gate, ...actions }, blocked: null };
}

export function fieldFigure(figure: "slice.csv" | "slice.png" | "surface.png", view: FieldViewState): { figure: string; ext: "csv" | "png" } {
  const [name, ext] = figure.split(".") as ["slice" | "surface", "csv" | "png"];
  return { figure: name === "slice" ? `slice-${AXIS_NAMES[view.axis]}${view.slice + 1}` : "surface", ext };
}

/**
 * The run whose orbitals and fields the stage offers: an SCF run itself, and for a field run the newest accepted SCF
 * run of the same structure and basis. Null when the simulation holds none.
 */
export function originFlow(run: AttemptSnapshot, basis: string | undefined): Flow<AttemptSnapshot | null> {
  return (replies) => {
    if (run.action !== "field") return { done: run };
    if (basis === undefined) return { done: null };
    const error = failure(replies);
    if (error) return { error };
    if (replies.length === 0) return { effect: { call: "getProject", args: [run.projectId] } };
    let at = 1;
    const jobs: JobResponse[] = [];
    let cursor: string | null = null;
    do {
      if (replies.length === at) {
        return { effect: { call: "listJobs", args: [{ projectId: run.projectId, ...(cursor === null ? {} : { cursor }) }] } };
      }
      const page: JobListResponse = value<JobListResponse>(replies[at++]!);
      jobs.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor !== null);
    const { recipes } = value<ProjectDetail>(replies[0]!);
    const mine = recipes.find((r) => r.id === run.recipeId);
    const scf = new Set(recipes.filter((r) => r.action === "scf" && r.structureId === mine?.structureId).map((r) => r.id));
    const candidates = jobs.map((j) => j.attempt)
      .filter((a) => scf.has(a.recipeId) && a.state === "succeeded" && a.validity === "accepted")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    for (const candidate of candidates) {
      if (replies.length === at) return { effect: { call: "listArtifacts", args: [candidate.id] } };
      const list = value<ArtifactListResponse>(replies[at++]!);
      if ((list.config as { basis?: { name: string } }).basis?.name === basis) return { done: candidate };
    }
    return { done: null };
  };
}
