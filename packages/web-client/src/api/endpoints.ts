import type {
  AttemptSnapshot, ArtifactListResponse, CapabilitiesResponse, ComparisonRequest, ComparisonResponse, CreateProjectRequest,
  CreateStructureRequest, DiagnosticsBundle, DiagnosticsRequest, ExportRequest, ExportResponse, HealthResponse, ImportOptions,
  ImportPreview, JobListResponse, JobResponse, JobsQuery, LiveControl, LiveControlState, PreferencesResponse, RerunRequest, ProjectDetail, ProjectDraft, ProjectListResponse,
  ProjectsQuery, PutDraftRequest, RecipeInput, RecipeRevision, RecipeValidation, StructureRevision, StudyRequest, StudyResponse,
  SubmitJobRequest, UpdatePreferencesRequest, UpdateProjectRequest,
} from "@bstudio/contracts";
import type { Result } from "@bstudio/domain-core";
import type { ClientLog } from "../clientLog.ts";
import { liveUrl } from "../live/watchLive.ts";
import { createHttp, type HttpOptions } from "./http.ts";
import type { ApiError } from "./problem.ts";
import { queryString } from "./request.ts";

export type CallOptions = { readonly idempotencyKey?: string; readonly ifMatch?: number; readonly signal?: AbortSignal };
export type KeyedOptions = CallOptions & { readonly idempotencyKey: string };
export type MatchOptions = CallOptions & { readonly ifMatch: number };
export type ImportUpload = { readonly file: Blob; readonly options: ImportOptions };

type Reply<T> = Promise<Result<T, ApiError>>;

export type Api = {
  readonly log: ClientLog;
  capabilities(o?: CallOptions): Reply<CapabilitiesResponse>;
  listProjects(query: ProjectsQuery, o?: CallOptions): Reply<ProjectListResponse>;
  createProject(body: CreateProjectRequest, o?: CallOptions): Reply<ProjectDetail>;
  getProject(pid: string, o?: CallOptions): Reply<ProjectDetail>;
  updateProject(pid: string, body: UpdateProjectRequest, o: MatchOptions): Reply<ProjectDetail>;
  deleteProject(pid: string, o?: CallOptions): Reply<void>;
  restoreProject(pid: string, o?: CallOptions): Reply<ProjectDetail>;
  getDraft(pid: string, o?: CallOptions): Reply<ProjectDraft>;
  putDraft(pid: string, body: PutDraftRequest, o: MatchOptions): Reply<ProjectDraft>;
  importStructure(pid: string, body: ImportUpload, o?: CallOptions): Reply<ImportPreview>;
  createStructure(pid: string, body: CreateStructureRequest, o?: CallOptions): Reply<StructureRevision>;
  getStructure(rid: string, o?: CallOptions): Reply<StructureRevision>;
  validateRecipe(pid: string, body: RecipeInput, o?: CallOptions): Reply<RecipeValidation>;
  createRecipe(pid: string, body: RecipeInput, o?: CallOptions): Reply<RecipeRevision>;
  submitJob(pid: string, body: SubmitJobRequest, o: KeyedOptions): Reply<JobResponse>;
  listJobs(query: JobsQuery, o?: CallOptions): Reply<JobListResponse>;
  getAttempt(aid: string, o?: CallOptions): Reply<AttemptSnapshot>;
  cancelAttempt(aid: string, o?: CallOptions): Reply<AttemptSnapshot>;
  /** `live` asks for the new attempt to have a live picture. */
  retryAttempt(aid: string, o: KeyedOptions & RerunRequest): Reply<JobResponse>;
  resumeAttempt(aid: string, o: KeyedOptions & RerunRequest): Reply<JobResponse>;
  listArtifacts(aid: string, o?: CallOptions): Reply<ArtifactListResponse>;
  createComparison(body: ComparisonRequest, o?: CallOptions): Reply<ComparisonResponse>;
  getComparison(id: string, o?: CallOptions): Reply<ComparisonResponse>;
  createStudy(body: StudyRequest, o: KeyedOptions): Reply<StudyResponse>;
  getStudy(sid: string, o?: CallOptions): Reply<StudyResponse>;
  createExport(body: ExportRequest, o: KeyedOptions): Reply<ExportResponse>;
  getExport(id: string, o?: CallOptions): Reply<ExportResponse>;
  getPreferences(o?: CallOptions): Reply<PreferencesResponse>;
  updatePreferences(body: UpdatePreferencesRequest, o: MatchOptions): Reply<PreferencesResponse>;
  exportDiagnostics(body: DiagnosticsRequest, o?: CallOptions): Reply<DiagnosticsBundle>;
  getLiveControl(aid: string, o?: CallOptions): Reply<LiveControlState>;
  setLiveControl(aid: string, body: LiveControl, o?: CallOptions): Reply<void>;
  healthLive(o?: CallOptions): Reply<HealthResponse>;
  healthReady(o?: CallOptions): Reply<HealthResponse>;
  eventsUrl(aid: string, after: number): string;
  /** The binary stream; read it with `watchLive`. */
  liveUrl(aid: string): string;
  artifactDataUrl(id: string, offset: number, count: number): string;
  exportDownloadUrl(id: string): string;
};

const PREFIX = "/api/v1";

const rerun = ({ live }: RerunRequest): { body?: RerunRequest } => (live === undefined ? {} : { body: { live } });

export function createApi(o: HttpOptions): Api {
  const root = o.baseUrl + PREFIX;
  const send = createHttp({ ...o, baseUrl: root });

  // `route` is the pattern of ROUTES; `params` fill its ":name" parts in order.
  function call<T>(
    method: string,
    route: string,
    params: readonly string[],
    extra: { query?: object; body?: unknown; health?: boolean } = {},
    options: CallOptions = {},
  ): Reply<T> {
    let next = 0;
    const path = route.replace(/:[a-z]+/g, () => encodeURIComponent(params[next++]!));
    const { idempotencyKey, ifMatch, signal } = options;
    return send<T>({
      method,
      route,
      path: path + queryString(extra.query ?? {}),
      signal,
      ...(extra.body === undefined ? {} : { body: extra.body }),
      ...(extra.health === undefined ? {} : { health: extra.health }),
      ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
      ...(ifMatch === undefined ? {} : { ifMatch }),
    });
  }

  return {
    log: o.log,
    capabilities: (c) => call("GET", "/capabilities", [], {}, c),
    listProjects: (query, c) => call("GET", "/projects", [], { query }, c),
    createProject: (body, c) => call("POST", "/projects", [], { body }, c),
    getProject: (pid, c) => call("GET", "/projects/:pid", [pid], {}, c),
    updateProject: (pid, body, c) => call("PATCH", "/projects/:pid", [pid], { body }, c),
    deleteProject: (pid, c) => call("DELETE", "/projects/:pid", [pid], {}, c),
    restoreProject: (pid, c) => call("POST", "/projects/:pid/restore", [pid], {}, c),
    getDraft: (pid, c) => call("GET", "/projects/:pid/draft", [pid], {}, c),
    putDraft: (pid, body, c) => call("PUT", "/projects/:pid/draft", [pid], { body }, c),
    importStructure: (pid, upload, c) => {
      const body = new FormData();
      body.set("file", upload.file);
      body.set("options", JSON.stringify(upload.options));
      return call("POST", "/projects/:pid/imports", [pid], { body }, c);
    },
    createStructure: (pid, body, c) => call("POST", "/projects/:pid/structures", [pid], { body }, c),
    getStructure: (rid, c) => call("GET", "/structures/:rid", [rid], {}, c),
    validateRecipe: (pid, body, c) => call("POST", "/projects/:pid/recipes/validate", [pid], { body }, c),
    createRecipe: (pid, body, c) => call("POST", "/projects/:pid/recipes", [pid], { body }, c),
    submitJob: (pid, body, c) => call("POST", "/projects/:pid/jobs", [pid], { body }, c),
    listJobs: (query, c) => call("GET", "/jobs", [], { query }, c),
    getAttempt: (aid, c) => call("GET", "/attempts/:aid", [aid], {}, c),
    cancelAttempt: (aid, c) => call("POST", "/attempts/:aid/cancel", [aid], {}, c),
    retryAttempt: (aid, c) => call("POST", "/attempts/:aid/retry", [aid], rerun(c), c),
    resumeAttempt: (aid, c) => call("POST", "/attempts/:aid/resume", [aid], rerun(c), c),
    listArtifacts: (aid, c) => call("GET", "/attempts/:aid/artifacts", [aid], {}, c),
    createComparison: (body, c) => call("POST", "/comparisons", [], { body }, c),
    getComparison: (id, c) => call("GET", "/comparisons/:id", [id], {}, c),
    createStudy: (body, c) => call("POST", "/studies", [], { body }, c),
    getStudy: (sid, c) => call("GET", "/studies/:sid", [sid], {}, c),
    createExport: (body, c) => call("POST", "/exports", [], { body }, c),
    getExport: (id, c) => call("GET", "/exports/:id", [id], {}, c),
    getPreferences: (c) => call("GET", "/preferences", [], {}, c),
    updatePreferences: (body, c) => call("PATCH", "/preferences", [], { body }, c),
    exportDiagnostics: (body, c) => call("POST", "/diagnostics/export", [], { body }, c),
    getLiveControl: (aid, c) => call("GET", "/attempts/:aid/live-control", [aid], {}, c),
    setLiveControl: (aid, body, c) => call("PUT", "/attempts/:aid/live-control", [aid], { body }, c),
    healthLive: (c) => call("GET", "/health/live", [], { health: true }, c),
    healthReady: (c) => call("GET", "/health/ready", [], { health: true }, c),
    eventsUrl: (aid, after) => `${root}/attempts/${encodeURIComponent(aid)}/events${queryString({ after })}`,
    liveUrl: (aid) => liveUrl(aid, o.baseUrl),
    artifactDataUrl: (id, offset, count) => `${root}/artifacts/${encodeURIComponent(id)}/data${queryString({ offset, count })}`,
    exportDownloadUrl: (id) => `${root}/exports/${encodeURIComponent(id)}/download`,
  };
}
