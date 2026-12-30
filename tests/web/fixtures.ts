// One typed constant per response fixture of plan 01 (decision W20).
// JSON imports widen string unions and tuples, so each is an assertion (`as`), not `satisfies`.
import type {
  ArtifactListResponse,
  AttemptSnapshot,
  CapabilitiesResponse,
  ComparisonResponse,
  DiagnosticsBundle,
  ExportResponse,
  HealthResponse,
  ImportPreview,
  JobListResponse,
  JobResponse,
  PreferencesResponse,
  Problem,
  ProjectDetail,
  ProjectDraft,
  ProjectListResponse,
  RecipeRevision,
  RecipeValidation,
  StreamEvent,
  StructureRevision,
  StudyResponse,
} from "@bstudio/contracts";
import capabilitiesJson from "../../packages/contracts/fixtures/api/capabilities.json" with { type: "json" };
import projectListJson from "../../packages/contracts/fixtures/api/project-list.json" with { type: "json" };
import projectDetailJson from "../../packages/contracts/fixtures/api/project-detail.json" with { type: "json" };
import projectDraftJson from "../../packages/contracts/fixtures/api/project-draft.json" with { type: "json" };
import importPreviewJson from "../../packages/contracts/fixtures/api/import-preview.json" with { type: "json" };
import structureRevisionJson from "../../packages/contracts/fixtures/api/structure-revision.json" with { type: "json" };
import recipeValidationJson from "../../packages/contracts/fixtures/api/recipe-validation.json" with { type: "json" };
import recipeRevisionJson from "../../packages/contracts/fixtures/api/recipe-revision.json" with { type: "json" };
import jobResponseJson from "../../packages/contracts/fixtures/api/job-response.json" with { type: "json" };
import jobListJson from "../../packages/contracts/fixtures/api/job-list.json" with { type: "json" };
import attemptRunningJson from "../../packages/contracts/fixtures/api/attempt-running.json" with { type: "json" };
import attemptSucceededJson from "../../packages/contracts/fixtures/api/attempt-succeeded.json" with { type: "json" };
import attemptNonconvergedJson from "../../packages/contracts/fixtures/api/attempt-nonconverged.json" with { type: "json" };
import attemptCancelledJson from "../../packages/contracts/fixtures/api/attempt-cancelled.json" with { type: "json" };
import streamEventsJson from "../../packages/contracts/fixtures/api/stream-events.json" with { type: "json" };
import artifactListMdJson from "../../packages/contracts/fixtures/api/artifact-list-md.json" with { type: "json" };
import artifactListRelaxJson from "../../packages/contracts/fixtures/api/artifact-list-relax.json" with { type: "json" };
import comparisonJson from "../../packages/contracts/fixtures/api/comparison.json" with { type: "json" };
import problemComparisonJson from "../../packages/contracts/fixtures/api/problem-comparison.json" with { type: "json" };
import studyJson from "../../packages/contracts/fixtures/api/study.json" with { type: "json" };
import exportJson from "../../packages/contracts/fixtures/api/export.json" with { type: "json" };
import preferencesJson from "../../packages/contracts/fixtures/api/preferences.json" with { type: "json" };
import diagnosticsJson from "../../packages/contracts/fixtures/api/diagnostics.json" with { type: "json" };
import healthJson from "../../packages/contracts/fixtures/api/health.json" with { type: "json" };

export const capabilities = capabilitiesJson as CapabilitiesResponse;
export const projectList = projectListJson as ProjectListResponse;
export const projectDetail = projectDetailJson as ProjectDetail;
export const projectDraft = projectDraftJson as ProjectDraft;
export const importPreview = importPreviewJson as ImportPreview;
export const structureRevision = structureRevisionJson as unknown as StructureRevision;
export const recipeValidation = recipeValidationJson as RecipeValidation;
export const recipeRevision = recipeRevisionJson as RecipeRevision;
export const jobResponse = jobResponseJson as JobResponse;
export const jobList = jobListJson as JobListResponse;
export const attemptRunning = attemptRunningJson as AttemptSnapshot;
export const attemptSucceeded = attemptSucceededJson as AttemptSnapshot;
export const attemptNonconverged = attemptNonconvergedJson as AttemptSnapshot;
export const attemptCancelled = attemptCancelledJson as AttemptSnapshot;
export const streamEvents = streamEventsJson as readonly StreamEvent[];
export const artifactListMd = artifactListMdJson as ArtifactListResponse;
export const artifactListRelax = artifactListRelaxJson as ArtifactListResponse;
export const comparison = comparisonJson as ComparisonResponse;
export const problemComparison = problemComparisonJson as Problem;
export const study = studyJson as StudyResponse;
export const exportResponse = exportJson as ExportResponse;
export const preferences = preferencesJson as PreferencesResponse;
export const diagnostics = diagnosticsJson as DiagnosticsBundle;
export const health = healthJson as HealthResponse;
