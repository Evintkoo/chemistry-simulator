import {
  API_PREFIX,
  type CanonicalStructure,
  type RecipeInput,
  type RecipeRevision,
  type RecipeValidation,
  type ResourceEstimate,
} from "@bstudio/contracts";
import type { DomainError, Result } from "@bstudio/domain-core/base";
import { composeRunConfig, encodeRunConfig, estimateResources, validateRecipe } from "@bstudio/domain-core/recipe";
import { Refusal, refuse, type Tx } from "@bstudio/server-kit";
import { isUuid, type Mount, uuidParam } from "../app.ts";
import { jsonBody } from "../body.ts";
import { editionCapabilities, readEngines } from "../capabilities.ts";
import { lockProject } from "./projects.ts";

export const decodeJson = <T>(bytes: Uint8Array): T => JSON.parse(new TextDecoder().decode(bytes)) as T;

/** The request that produced a stored config: parameters are C1 without the envelope; quantum keeps only the basis name. */
export function recipeInputOf(
  config: Record<string, unknown>,
  structureId: string,
  inputs: RecipeInput["inputs"],
): RecipeInput {
  const { schema_version: _v, edition: _e, action, units: _u, seed, structure: _s, inputs: _i, ...parameters } = config;
  if (parameters.basis !== undefined) parameters.basis = { name: (parameters.basis as { name: string }).name };
  return {
    structureId,
    action: action as RecipeInput["action"],
    seed: seed as number,
    parameters,
    inputs,
  };
}

/** Input runs: same project, `succeeded` and `accepted`; identified by their manifest digest. */
async function inputRuns(tx: Tx, projectId: string, inputs: RecipeInput["inputs"]) {
  const runs: {
    name: RecipeInput["inputs"][number]["name"];
    config: Record<string, unknown>;
    sha256: string;
    structureId: string;
  }[] = [];
  for (const { name, attemptId } of inputs) {
    const [row] = isUuid(attemptId)
      ? await tx<
        { state: string; validity: string | null; config: Uint8Array; structure_id: string; manifest: string | null }[]
      >`select a.state, a.validity, r.config, r.structure_id,
               (select sha256 from app.artifacts m where m.attempt_id = a.id and m.name = 'manifest.json') as manifest
          from app.attempts a join app.jobs j on j.id = a.job_id join app.recipe_revisions r on r.id = j.recipe_id
         where a.id = ${attemptId} and j.project_id = ${projectId}`
      : [];
    if (row === undefined) refuse("not_found", "input attempt not found");
    if (row.state !== "succeeded" || row.validity !== "accepted" || row.manifest === null) {
      refuse("scientific_validation", "an input run is not accepted", [
        { path: "/inputs", code: "input_not_accepted", message: `input ${name} is not an accepted result` },
      ]);
    }
    runs.push({ name, config: decodeJson(row.config), sha256: row.manifest, structureId: row.structure_id });
  }
  return runs;
}

export type BuiltRecipe = {
  structureId: string;
  config: Record<string, unknown>;
  bytes: Uint8Array;
  sha256: string;
  estimate: ResourceEstimate;
  memoryBudgetMib: number;
};

/** Validates a recipe inside the caller's transaction; refusals are thrown. */
export async function buildRecipe(
  tx: Tx,
  dataDir: string,
  projectId: string,
  input: RecipeInput,
): Promise<BuiltRecipe> {
  const { edition } = await lockProject(tx, projectId, false);
  const published = await readEngines(dataDir);
  if (published === null) refuse("unavailable", "no engine has registered yet");
  const engine = published.engines.find((e) => e.edition === edition);
  if (engine === undefined) refuse("unsupported", "no engine for this edition");
  const [failed] = await tx`
    select 1 from app.verifications where engine_digest = ${engine.digest} and status = 'fail' limit 1`;
  if (failed !== undefined) refuse("unsupported", "this engine build failed a reference check");

  const runs = await inputRuns(tx, projectId, input.inputs);
  // A vacancy formation energy is defined on the pristine structure.
  const pristine = runs.find((r) => r.name === "pristine");
  const structureId = input.action === "analyze" && pristine !== undefined ? pristine.structureId : input.structureId;
  const [row] = isUuid(structureId)
    ? await tx<{ canonical: Uint8Array }[]>`
        select canonical from app.structure_revisions where project_id = ${projectId} and id = ${structureId}`
    : [];
  if (row === undefined) refuse("not_found", "structure not found");

  const caps = { ...await editionCapabilities(engine), engineMemoryMib: published.engineMemoryMib };
  const validated = validateRecipe(decodeJson<CanonicalStructure>(row.canonical), { ...input, structureId }, caps, runs);
  if (!validated.ok) throw new Refusal(validated.error);
  const config = composeRunConfig(validated.value) as Record<string, unknown>;
  const memoryBudgetMib = (config.execution as { memory_budget_mib: number }).memory_budget_mib;
  if (memoryBudgetMib > published.engineMemoryMib - 512) {
    refuse("scientific_validation", "the memory budget is larger than the engine has", [
      { path: "/execution/memory_budget_mib", code: "budget_exceeded", message: "above the engine total" },
    ]);
  }
  const encoded: Result<{ bytes: Uint8Array; sha256: string }, DomainError> = await encodeRunConfig(
    composeRunConfig(validated.value),
  );
  if (!encoded.ok) throw new Refusal(encoded.error);
  return {
    structureId,
    config,
    bytes: encoded.value.bytes,
    sha256: encoded.value.sha256,
    estimate: estimateResources(validated.value),
    memoryBudgetMib,
  };
}

export async function insertRecipe(tx: Tx, projectId: string, input: RecipeInput, built: BuiltRecipe) {
  const [row] = await tx<{ id: string; created_at: Date }[]>`
    insert into app.recipe_revisions (project_id, structure_id, action, config, config_sha256, inputs, estimate, memory_budget_mib)
    values (${projectId}, ${built.structureId}, ${input.action}, ${built.bytes}, ${built.sha256}, ${tx.json(input.inputs)}::jsonb,
            ${tx.json({ ...built.estimate })}::jsonb, ${built.memoryBudgetMib}) returning id, created_at`;
  return row;
}

// Refusals about the recipe itself are the answer of `validate`; the others stay errors.
const VERDICT = ["validation", "scientific_validation", "unsupported", "payload_too_large"];

export const recipes: Mount = (app, { sql, config }) => {
  app.post(`${API_PREFIX}/projects/:pid/recipes/validate`, async (c) => {
    const id = uuidParam(c, "pid");
    const input = await jsonBody<RecipeInput>(c, "recipe-input");
    let verdict: RecipeValidation;
    try {
      const built = await sql.begin((tx) => buildRecipe(tx, config.dataDir, id, input)) as BuiltRecipe;
      verdict = { ok: true, issues: [], estimate: built.estimate };
    } catch (e) {
      if (!(e instanceof Refusal) || !VERDICT.includes(e.error.code)) throw e;
      const { code, message, issues } = e.error;
      verdict = { ok: false, issues: [...issues ?? [{ path: "", code, message }]], estimate: null };
    }
    return c.json(verdict);
  });

  app.post(`${API_PREFIX}/projects/:pid/recipes`, async (c) => {
    const id = uuidParam(c, "pid");
    const input = await jsonBody<RecipeInput>(c, "recipe-input");
    const revision = await sql.begin(async (tx) => {
      await lockProject(tx, id, true);
      const built = await buildRecipe(tx, config.dataDir, id, input);
      const row = await insertRecipe(tx, id, input, built);
      return {
        id: row.id,
        structureId: built.structureId,
        action: input.action,
        configSha256: built.sha256,
        createdAt: row.created_at.toISOString(),
        projectId: id,
        config: built.config,
        estimate: built.estimate,
      } satisfies RecipeRevision;
    });
    return c.json(revision as RecipeRevision, 201);
  });
};
