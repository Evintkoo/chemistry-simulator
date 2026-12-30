// Request and response types of the HTTP API under /api/v1 (program contract C6).
import type { MaterialsStructure, QuantumStructure, ResultManifest } from "../generated/types.ts";

export type Edition = "materials" | "quantum";
export type ErrorCode = "validation"|"forbidden"|"not_found"|"conflict"|"payload_too_large"|"scientific_validation"
  |"unsupported"|"queue_full"|"integrity"|"unavailable";
export type Issue = { readonly path: string; readonly code: string; readonly message: string };
export type AttemptState = "queued"|"starting"|"running"|"cancelling"|"finalizing"|"succeeded"|"failed"|"cancelled"|"interrupted"|"nonconverged";
export type Validity = "accepted" | "partial" | "invalid";
export type ArrayDtype = "f64"|"f32"|"u32"|"i32";
export type CanonicalStructure = MaterialsStructure | QuantumStructure;
export interface Problem { type: string; title: string; status: number; code: ErrorCode; detail: string; traceId: string; recoverable: boolean; issues: Issue[] }
export interface BasisSet { name: string; version: string; source: string; sha256: string; shells: { z: number; l: 0|1; exponents: number[]; coefficients: number[] }[] }
export interface BasisCatalog { schema: "basis-catalog/1"; bse_version: string; entries: BasisSet[] }
export interface EditionCapabilities { edition: Edition; engineVersion: string; workerDigest: string; actions: string[]; features: string[]; basisSets: BasisSet[] }  // basisSets empty for materials
export interface ReferenceRow { gate: string; datasetVersion: string; measured: number | null; tolerance: number; status: "pass"|"fail"|"not_run"; inputSha256: string; engineDigest: string; citation: string }
export interface CapabilitiesResponse { editions: EditionCapabilities[];
  limits: { maxAtoms: 32768; maxAo: 64; maxUploadBytes: 67108864; maxGrid: 128; maxMemoryMib: 4096; maxStudyPoints: 64; defaultMemoryMib: number };
  queue: { running: number; queued: number; slots: number; maxQueued: 64 }; storage: { usedBytes: number; freeBytes: number };
  retentionDays: number; references: ReferenceRow[] }
export interface ProjectSummary { id: string; edition: Edition; name: string; rowVersion: number; createdAt: string; archivedAt: string | null; deletedAt: string | null; purgeAt: string | null }
export interface ProjectDraft { projectId: string; rowVersion: number; updatedAt: string | null; structure: Record<string, unknown> | null; recipe: Record<string, unknown> | null }
export interface PutDraftRequest { structure: Record<string, unknown> | null; recipe: Record<string, unknown> | null }
export interface ProjectDetail extends ProjectSummary { structures: StructureSummary[]; recipes: RecipeSummary[]; studies: { id: string; kind: StudyKind; createdAt: string }[] }
export interface ProjectListResponse { items: ProjectSummary[]; nextCursor: string | null }
export interface ProjectsQuery { edition?: Edition; q?: string; cursor?: string; limit?: number; archived?: boolean; deleted?: boolean }
export interface CreateProjectRequest { name: string; edition: Edition; duplicateOf?: string }
export interface UpdateProjectRequest { name?: string; archived?: boolean }
export type ImportOptions = { redistribution?: "allowed"|"restricted" } & (
  { format: "xyz"|"extxyz"; units: "lj_reduced"; cell?: [number,number,number] }
  | { format: "molecule_xyz"; units: "angstrom"|"bohr"; charge: number; multiplicity: number });
export interface ImportPreview { importId: string; originalSha256: string; structure: CanonicalStructure; atomCount: number; warnings: Issue[] }
export type CreateStructureRequest = { parentId: string | null } & (
  { source: "import"; importId: string; options: ImportOptions } | { source: "inline"; structure: CanonicalStructure });
export interface StructureSummary { id: string; parentId: string | null; sha256: string; atomCount: number; createdAt: string }
export interface StructureRevision extends StructureSummary { projectId: string; units: string; structure: CanonicalStructure }
// parameters = the C1 config without schema_version, edition, action, units, seed, structure, inputs; quantum gives basis: { name } only (D20)
export interface RecipeInput { structureId: string; action: "md"|"mc"|"relax"|"analyze"|"scf"|"field"; seed: number;
  parameters: Record<string, unknown>; inputs: { name: "run"|"pristine"|"vacancy"|"scf"; attemptId: string }[] }
export interface ResourceEstimate { memoryMib: number; outputBytes: number; wallLimitS: number; aoCount: number | null }
export interface RecipeValidation { ok: boolean; issues: Issue[]; estimate: ResourceEstimate | null }
export interface RecipeSummary { id: string; structureId: string; action: string; configSha256: string; createdAt: string }
export interface RecipeRevision extends RecipeSummary { projectId: string; config: Record<string, unknown>; estimate: ResourceEstimate }
export interface SubmitJobRequest { recipeId: string; live?: boolean }
/** Body of retry and resume, which may also be left empty. */
export interface RerunRequest { live?: boolean }
// Live preview (docs/specs/2026-12-30-live-simulation.md, L2 and L3). Nothing here is a stored result.
/** PUT /attempts/:aid/live-control; `stepsPerSecond` 0 is full speed, at most LIVE_MAX_STEPS_PER_SECOND. */
export interface LiveControl { paused: boolean; stepsPerSecond: number }
/** GET /attempts/:aid/live-control, and the JSON message of the live stream: what holds now. `live` false: the run
 *  has no live picture, and `paused` and `stepsPerSecond` are false and 0. */
export interface LiveControlState extends LiveControl { live: boolean }
interface LiveHeaderBase { seq: number; step: number; total: number | null; values: Record<string, number>;
  arrays: { name: string; shape: number[] }[] }
/** `positions` [N,3] wrapped in the cell and `scalar` [N]. `values` are per run, not per atom. */
export interface LiveAtomsHeader extends LiveHeaderBase { kind: "atoms"; action: "md" | "mc" | "relax"; time?: number;
  cell: [number, number, number]; scalar_name: "speed" | "energy" | "force" }
/** `density` [nx,ny,nz]; `step` is the SCF iteration; lengths in bohr. */
export interface LiveDensityHeader extends LiveHeaderBase { kind: "density"; action: "scf";
  atoms: { z: number; xyz_bohr: [number, number, number] }[]; origin: [number, number, number]; spacing: number }
/** The JSON header of one frame. The frame is "BSLV", u32 version 1, u32 header length, header, f32 arrays. */
export type LiveHeader = LiveAtomsHeader | LiveDensityHeader;
export interface AttemptSnapshot { id: string; jobId: string; projectId: string; projectName: string; recipeId: string; edition: Edition; action: string; attemptNo: number;
  state: AttemptState; validity: Validity | null; errorCode: string | null; seq: number; progress: { step: number; total: number | null } | null;
  phase: string | null; createdAt: string; startedAt: string | null; finishedAt: string | null; resumeOf: string | null; studyId: string | null;
  /** The attempt was queued as a live run: repeating it the same way means `live: true`. */
  live: boolean;
  /** Only on a queued attempt while another one runs: what it waits for. */
  waitingFor?: WaitingFor }
/** The run in the slot. `paused` as in force now: a live run that somebody watches and has paused. */
export interface WaitingFor { attemptId: string; jobId: string; projectId: string; projectName: string; edition: Edition; action: string; state: AttemptState; paused: boolean }
export interface JobResponse { jobId: string; attempt: AttemptSnapshot }
export interface JobListResponse { items: JobResponse[]; nextCursor: string | null }
export interface JobsQuery { state?: AttemptState; edition?: Edition; projectId?: string; studyId?: string; cursor?: string }
export type StreamEvent = { seq: number; attemptId: string; at: string } & (
  { type: "phase"; phase: string; state: AttemptState } | { type: "metrics"; step: number; total: number | null; values: Record<string, number> } |
  { type: "warning"; code: string } | { type: "terminal"; state: AttemptState; validity: Validity | null; code: string | null } | { type: "resync" });
export interface ArtifactInfo { id: string; attemptId: string; name: string; kind: string; sha256: string; bytes: number;
  dtype: ArrayDtype | null; shape: number[] | null; units: string | null; validity: Validity }
export interface ArtifactListResponse { manifest: ResultManifest | null; config: Record<string, unknown>; artifacts: ArtifactInfo[] }
export interface ComparisonRequest { attemptIds: string[]; allowModelDifference: boolean }
export interface ComparisonResponse { id: string; compatible: true; differences: { path: string; values: unknown[] }[];
  series: { attemptId: string; artifactIds: string[]; summary: Record<string, { value: number; units: string }> }[] }
export type StudyKind = "sweep"|"bond_scan"|"vacancy";
export type StudyRequest = { projectId: string; recipeId: string } & (
  { kind: "sweep"; temperatures: number[]; densities: number[]; seeds: number[] } | { kind: "bond_scan"; distancesBohr: number[] } | { kind: "vacancy"; atomId: number });
// label keys: sweep {temperature, density, seed}; bond_scan {distanceBohr}; vacancy {vacancy: 0|1}. attempt = latest (D19)
export interface StudyResponse { id: string; projectId: string; kind: StudyKind; createdAt: string;
  points: { index: number; label: Record<string, number>; jobId: string; attempt: AttemptSnapshot }[] }
export interface ExportRequest { attemptIds: string[] }
export interface ExportResponse { id: string; state: "queued"|"running"|"succeeded"|"failed"|"expired"; sha256: string | null; bytes: number | null; expiresAt: string | null; errorCode: string | null }
export interface PreferencesResponse { rowVersion: number; theme: "light"|"dark"|"system"; numberFormat: "auto"|"scientific" }
export interface UpdatePreferencesRequest { theme?: "light"|"dark"|"system"; numberFormat?: "auto"|"scientific" }
export interface DiagnosticsRequest { attemptIds: string[] }
export interface DiagnosticsBundle { generatedAt: string; version: string; attempts: { id: string; state: AttemptState; errorCode: string | null; wallMs: number | null; engineVersion: string; workerDigest: string }[] }
export interface HealthResponse { status: "ok"|"unavailable"; checks: Record<string, boolean>; diskFreeBytes: number; integrityErrors: number }
export const API_PREFIX = "/api/v1";
export const VERSION_HEADER = "x-app-version";
export const IDEMPOTENCY_HEADER = "Idempotency-Key";     // jobs, studies, exports, retry, resume
export const IF_MATCH_HEADER = "If-Match";                 // and ETag: the decimal rowVersion, unquoted; 0 = no draft yet
export const ARTIFACT_HEADERS = { dtype: "x-bsim-dtype", shape: "x-bsim-shape", offset: "x-bsim-offset" } as const;
export const MAX_ARTIFACT_CHUNK_BYTES = 8388608;
export const LIVE_MAGIC = "BSLV";
export const LIVE_MAX_FRAME_BYTES = 2097152;
export const LIVE_MAX_STEPS_PER_SECOND = 1000000;
/** A rate is 0 (full speed) or at least this. */
export const LIVE_MIN_STEPS_PER_SECOND = 0.01;
/** The length that marks the end of a live stream; nothing follows it. A stream closed without it was lost. */
export const LIVE_END = 0xffffffff;
/** Speed of a run submitted with `live: true`, in steps (md), sweeps (mc), minimiser steps or iterations per second. */
export const LIVE_DEFAULT_SPEED = { md: 600, mc: 30, relax: 20, scf: 1.5 } as const;
/** Every route, without API_PREFIX. */
export const ROUTES: readonly { method: "GET"|"POST"|"PUT"|"PATCH"|"DELETE"; path: string; status: number }[] = [
  { method: "GET", path: "/capabilities", status: 200 },
  { method: "GET", path: "/projects", status: 200 },
  { method: "POST", path: "/projects", status: 201 },
  { method: "GET", path: "/projects/:pid", status: 200 },
  { method: "PATCH", path: "/projects/:pid", status: 200 },
  { method: "DELETE", path: "/projects/:pid", status: 204 },
  { method: "POST", path: "/projects/:pid/restore", status: 200 },
  { method: "GET", path: "/projects/:pid/draft", status: 200 },
  { method: "PUT", path: "/projects/:pid/draft", status: 200 },
  { method: "POST", path: "/projects/:pid/imports", status: 200 },
  { method: "POST", path: "/projects/:pid/structures", status: 201 },
  { method: "GET", path: "/structures/:rid", status: 200 },
  { method: "POST", path: "/projects/:pid/recipes/validate", status: 200 },
  { method: "POST", path: "/projects/:pid/recipes", status: 201 },
  { method: "POST", path: "/projects/:pid/jobs", status: 202 },
  { method: "GET", path: "/jobs", status: 200 },
  { method: "GET", path: "/attempts/:aid", status: 200 },
  { method: "POST", path: "/attempts/:aid/cancel", status: 202 },
  { method: "POST", path: "/attempts/:aid/retry", status: 202 },
  { method: "POST", path: "/attempts/:aid/resume", status: 202 },
  { method: "GET", path: "/attempts/:aid/events", status: 200 },
  { method: "GET", path: "/attempts/:aid/live", status: 200 },
  { method: "GET", path: "/attempts/:aid/live-control", status: 200 },
  { method: "PUT", path: "/attempts/:aid/live-control", status: 204 },
  { method: "GET", path: "/attempts/:aid/artifacts", status: 200 },
  { method: "GET", path: "/artifacts/:id/data", status: 200 },
  { method: "POST", path: "/comparisons", status: 201 },
  { method: "GET", path: "/comparisons/:id", status: 200 },
  { method: "POST", path: "/studies", status: 202 },
  { method: "GET", path: "/studies/:sid", status: 200 },
  { method: "POST", path: "/exports", status: 202 },
  { method: "GET", path: "/exports/:id", status: 200 },
  { method: "GET", path: "/exports/:id/download", status: 200 },
  { method: "GET", path: "/preferences", status: 200 },
  { method: "PATCH", path: "/preferences", status: 200 },
  { method: "POST", path: "/diagnostics/export", status: 200 },
  { method: "GET", path: "/health/live", status: 200 },
  { method: "GET", path: "/health/ready", status: 200 },
];
