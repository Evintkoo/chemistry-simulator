// Studies (many jobs, all or none) and comparisons.
import {
  API_PREFIX,
  type AttemptState,
  type CanonicalStructure,
  type ComparisonRequest,
  type ComparisonResponse,
  type Edition,
  type StudyKind,
  type StudyRequest,
  type StudyResponse,
  type Validity,
} from "@bstudio/contracts";
import { canonicalize, type Json, sha256Hex } from "@bstudio/domain-core/base";
import { checkComparable, planStudy, type StudyPoint } from "@bstudio/domain-core/study";
import { Refusal, refuse, type Sql, type Tx } from "@bstudio/server-kit";
import { type Ctx, type Deps, idempotencyKey, isUuid, type Mount, uuidParam } from "../app.ts";
import { jsonBody } from "../body.ts";
import { type ArtifactRow, readRange } from "./artifacts.ts";
import { checkQueue, latestSnapshot, lockQueue, logRefusal, submitJob } from "./jobs.ts";
import { lockProject } from "./projects.ts";
import { type BuiltRecipe, buildRecipe, decodeJson, insertRecipe, recipeInputOf } from "./recipes.ts";
import { atomCount, structureUnits } from "./structures.ts";

export type FoundAttempt = {
  id: string;
  state: AttemptState;
  validity: Validity | null;
  config: Uint8Array;
  project_name: string;
  original_sha256: string | null;
  original_redistributable: boolean;
};

/** All the named attempts, their projects locked against deletion; 404 unless every one is visible. */
export async function lockAttempts(tx: Tx, attemptIds: readonly string[]): Promise<FoundAttempt[]> {
  if (new Set(attemptIds).size !== attemptIds.length) refuse("validation", "an attempt is named twice");
  if (!attemptIds.every(isUuid)) refuse("not_found", "attempt not found");
  await tx`
    select p.id from app.projects p join app.jobs j on j.project_id = p.id join app.attempts a on a.job_id = j.id
     where a.id = any(${[...attemptIds]}::uuid[]) and p.deleted_at is null order by p.id for share of p`;
  const rows = await tx<FoundAttempt[]>`
    select a.id, a.state, a.validity, r.config, p.name as project_name, s.original_sha256, s.original_redistributable
      from app.attempts a join app.jobs j on j.id = a.job_id join app.projects p on p.id = j.project_id
      join app.recipe_revisions r on r.id = j.recipe_id join app.structure_revisions s on s.id = r.structure_id
     where a.id = any(${[...attemptIds]}::uuid[]) and p.deleted_at is null`;
  if (rows.length !== attemptIds.length) refuse("not_found", "attempt not found");
  return attemptIds.map((id) => rows.find((r) => r.id === id.toLowerCase())!);
}

type Summary = Record<string, unknown>;

/** The artifacts of an attempt and the summary of its manifest. */
export async function attemptFiles(deps: Deps, c: Ctx, q: Sql | Tx, attemptId: string) {
  const rows = await q<ArtifactRow[]>`select * from app.artifacts where attempt_id = ${attemptId} order by name`;
  const manifest = rows.find((r) => r.name === "manifest.json");
  let summary: Summary = {};
  if (manifest !== undefined) {
    const stream = await readRange(deps, c, manifest, 0, manifest.bytes);
    summary = (await new Response(stream).json() as { summary?: Summary }).summary ?? {};
  }
  return { rows, summary };
}

const scalars = (summary: Summary) =>
  Object.fromEntries(
    Object.entries(summary).filter(([, v]) => typeof v === "object" && v !== null && !Array.isArray(v) && "value" in v),
  ) as Record<string, { value: number; units: string }>;

async function studyResponse(q: Sql | Tx, id: string): Promise<StudyResponse> {
  const [study] = await q<
    { project_id: string; kind: StudyKind; plan: { labels: Record<string, number>[] }; created_at: Date }[]
  >`select s.project_id, s.kind, s.plan, s.created_at from app.studies s join app.projects p on p.id = s.project_id
     where s.id = ${id} and p.deleted_at is null`;
  if (study === undefined) refuse("not_found", "study not found");
  const jobs = await q<{ id: string; study_index: number }[]>`
    select id, study_index from app.jobs where study_id = ${id} order by study_index`;
  const points: StudyResponse["points"] = [];
  for (const job of jobs) {
    points.push({
      index: job.study_index,
      label: study.plan.labels[job.study_index],
      jobId: job.id,
      attempt: await latestSnapshot(q, job.id),
    });
  }
  return { id, projectId: study.project_id, kind: study.kind, createdAt: study.created_at.toISOString(), points };
}

/** Stores a point's structure (unless it is the base one) and recipe, under the same rules as a single submit. */
async function storePoint(
  tx: Tx,
  dataDir: string,
  projectId: string,
  edition: Edition,
  base: { id: string; sha256: string },
  point: StudyPoint,
): Promise<{ recipeId: string; built: BuiltRecipe }> {
  const text = canonicalize(point.structure as unknown as Json);
  if (!text.ok) throw new Refusal(text.error);
  const canonical = new TextEncoder().encode(text.value);
  const sha256 = await sha256Hex(canonical);
  let structureId = base.id;
  if (sha256 !== base.sha256) {
    const [row] = await tx<{ id: string }[]>`
      insert into app.structure_revisions (project_id, parent_id, sha256, canonical, atom_count, units)
      values (${projectId}, ${base.id}, ${sha256}, ${canonical}, ${atomCount(point.structure)}, ${structureUnits(edition)}) returning id`;
    structureId = row.id;
  }
  const input = recipeInputOf(point.recipe.config as unknown as Record<string, unknown>, structureId, []);
  const built = await buildRecipe(tx, dataDir, projectId, input);
  const recipe = await insertRecipe(tx, projectId, input, built);
  return { recipeId: recipe.id, built };
}

export const studies: Mount = (app, deps) => {
  const { sql, config, log } = deps;

  app.post(`${API_PREFIX}/studies`, async (c) => {
    const key = idempotencyKey(c);
    const request = await jsonBody<StudyRequest>(c, "study-request");
    const { projectId, recipeId } = request;
    if (!isUuid(projectId) || !isUuid(recipeId)) refuse("not_found", "recipe not found");
    const text = canonicalize(request as unknown as Json);
    if (!text.ok) throw new Refusal(text.error);
    const requestSha256 = await sha256Hex(text.value);
    const about = { edition: "", action: "" };

    let result: { response: StudyResponse; created: boolean };
    try {
      result = await sql.begin(async (tx) => {
        await lockQueue(tx);
        const [project] = await tx<{ edition: Edition; archived_at: Date | null }[]>`
          select edition, archived_at from app.projects where id = ${projectId} and deleted_at is null for share`;
        if (project === undefined) refuse("not_found", "project not found");
        const [before] = await tx<{ id: string; request_sha256: string }[]>`
          select id, request_sha256 from app.studies where idempotency_key = ${key}`;
        if (before !== undefined) {
          if (before.request_sha256 !== requestSha256) refuse("conflict", "the key was used for another request");
          return { response: await studyResponse(tx, before.id), created: false };
        }
        if (project.archived_at !== null) refuse("conflict", "the project is archived");

        const [base] = await tx<
          { action: string; config: Uint8Array; structure_id: string; canonical: Uint8Array; sha256: string }[]
        >`select r.action, r.config, r.structure_id, s.canonical, s.sha256
            from app.recipe_revisions r join app.structure_revisions s on s.id = r.structure_id
           where r.project_id = ${projectId} and r.id = ${recipeId}`;
        if (base === undefined) refuse("not_found", "recipe not found");
        about.edition = project.edition;
        about.action = base.action;
        const planned = planStudy(
          { structureId: base.structure_id, config: decodeJson(base.config) },
          decodeJson<CanonicalStructure>(base.canonical),
          request,
          base.sha256,
        );
        if (!planned.ok) throw new Refusal(planned.error);

        const stored = [];
        for (const point of planned.value) {
          stored.push(
            await storePoint(tx, config.dataDir, projectId, project.edition, { id: base.structure_id, sha256: base.sha256 }, point),
          );
        }
        await checkQueue(tx, config.dataDir, stored.map((s) => s.built.estimate.outputBytes));
        const plan = { labels: planned.value.map((p) => p.label) };
        const [{ id }] = await tx<{ id: string }[]>`
          insert into app.studies (project_id, kind, plan, idempotency_key, request_sha256)
          values (${projectId}, ${request.kind}, ${tx.json(plan)}::jsonb, ${key}, ${requestSha256}) returning id`;
        for (const [index, { recipeId }] of stored.entries()) {
          await submitJob(tx, {
            projectId,
            recipeId,
            key: `study:${id}:${index}`,
            requestSha256,
            studyId: id,
            studyIndex: index,
          });
        }
        return { response: await studyResponse(tx, id), created: true };
      }) as { response: StudyResponse; created: boolean };
    } catch (e) {
      logRefusal(deps, c, about.edition, about.action, e);
      throw e;
    }
    if (result.created) {
      log({ event: "study_submitted", kind: result.response.kind, count: result.response.points.length, trace_id: c.get("traceId") });
    }
    return c.json(result.response, 202);
  });

  app.get(`${API_PREFIX}/studies/:sid`, async (c) => c.json(await studyResponse(sql, uuidParam(c, "sid"))));

  app.post(`${API_PREFIX}/comparisons`, async (c) => {
    const request = await jsonBody<ComparisonRequest>(c, "comparison-request");
    const response = await sql.begin(async (tx) => {
      const found = await lockAttempts(tx, request.attemptIds);
      const compared = checkComparable(
        found.map((a) => ({ config: decodeJson<Json>(a.config), validity: a.validity, state: a.state })),
        request.allowModelDifference,
      );
      if (!compared.ok) throw new Refusal(compared.error);
      const series: ComparisonResponse["series"] = [];
      for (const attempt of found) {
        const { rows, summary } = await attemptFiles(deps, c, tx, attempt.id);
        series.push({ attemptId: attempt.id, artifactIds: rows.map((r) => r.id), summary: scalars(summary) });
      }
      const result = { compatible: true as const, differences: compared.value, series };
      const [{ id }] = await tx<{ id: string }[]>`
        insert into app.comparisons (attempt_ids, result)
        values (${found.map((a) => a.id)}::uuid[], ${tx.json(result as never)}::jsonb) returning id`;
      return { id, ...result } satisfies ComparisonResponse;
    });
    return c.json(response as ComparisonResponse, 201);
  });

  app.get(`${API_PREFIX}/comparisons/:id`, async (c) => {
    const id = uuidParam(c, "id");
    // Hidden as soon as one of its projects is in the bin.
    const [row] = await sql<{ result: Omit<ComparisonResponse, "id"> }[]>`
      select c.result from app.comparisons c where c.id = ${id} and cardinality(c.attempt_ids) =
        (select count(*) from app.attempts a join app.jobs j on j.id = a.job_id join app.projects p on p.id = j.project_id
          where a.id = any(c.attempt_ids) and p.deleted_at is null)`;
    if (row === undefined) refuse("not_found", "comparison not found");
    return c.json({ id, ...row.result } satisfies ComparisonResponse);
  });
};
