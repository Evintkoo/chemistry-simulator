// The API as the browser uses it, and the stored files as they lie on the volume.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createApi, createClientLog, type Api, type ApiError } from "@bstudio/web-client";
import type { ArtifactInfo, AttemptSnapshot, AttemptState, Edition, JobResponse, ProjectDetail, RecipeInput } from "@bstudio/contracts";
import type { Result } from "@bstudio/domain-core";
import { baseUrl, ROOT, stack } from "./stack.ts";

export const TERMINAL: ReadonlySet<AttemptState> = new Set(["succeeded", "failed", "cancelled", "interrupted", "nonconverged"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function api(): Api {
  const origin = new URL(baseUrl).origin;
  return createApi({
    baseUrl: origin,
    // A browser sends Origin on every mutation; the API refuses one without it.
    fetchImpl: (input, init) => fetch(input, { ...init, headers: { ...(init?.headers as Record<string, string>), Origin: origin } }),
    log: createClientLog({ level: "info", now: Date.now }),
    onServerVersion: () => {},
  });
}

/** The value of a reply, or an error that names the refusal. */
export async function unwrap<T>(reply: Promise<Result<T, ApiError>>): Promise<T> {
  const result = await reply;
  if (result.ok) return result.value;
  const { code, status, message, issues } = result.error;
  throw new Error(`${code} ${status}: ${message} ${JSON.stringify(issues)}`);
}

export function newProject(edition: Edition, name?: string): Promise<ProjectDetail> {
  return unwrap(api().createProject({ edition, name: name ?? `it ${randomUUID().slice(0, 8)}` }));
}

/** A recipe, then a job for it. */
export async function submit(projectId: string, input: RecipeInput): Promise<JobResponse> {
  const client = api();
  const recipe = await unwrap(client.createRecipe(projectId, input));
  return unwrap(client.submitJob(projectId, { recipeId: recipe.id }, { idempotencyKey: randomUUID() }));
}

export async function settle(attemptId: string, timeoutMs: number): Promise<AttemptSnapshot> {
  const client = api();
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const attempt = await unwrap(client.getAttempt(attemptId));
    if (TERMINAL.has(attempt.state)) return attempt;
    if (Date.now() >= deadline) throw new Error(`attempt ${attemptId} still ${attempt.state} after ${timeoutMs} ms`);
    await new Promise((done) => setTimeout(done, Math.min(200, Math.max(1, deadline - Date.now()))));
  }
}

/** Copies an attempt's artifacts from the volume into `dir`, named as stored. Not through the API. */
export async function stored(attemptId: string, dir: string): Promise<ArtifactInfo[]> {
  if (!UUID.test(attemptId)) throw new Error(`not an attempt id: ${attemptId}`);
  const text = await stack("sql", `select coalesce(json_agg(json_build_object('id', id, 'attemptId', attempt_id, 'name', name,
    'kind', kind, 'sha256', sha256, 'bytes', bytes, 'dtype', dtype, 'shape', shape, 'units', units, 'validity', validity)
    order by name), '[]') from app.artifacts where attempt_id = '${attemptId}'`);
  const artifacts = JSON.parse(text) as ArtifactInfo[];
  if (artifacts.length === 0) throw new Error(`attempt ${attemptId} has no stored artifacts`);
  mkdirSync(dir, { recursive: true });
  for (const a of artifacts) await stack("cp", a.sha256, join(dir, a.name));
  return artifacts;
}

/** Decodes a `.bsar` file with bsim_read.py, which shares no code with the product. */
export function read(file: string): { header: object; payload: Uint8Array } {
  const out = execFileSync(
    "uv",
    ["run", "--frozen", "--project", ROOT, "python", "-I", `${ROOT}/tests/integration/py/bsim_read.py`, "array", file],
    { encoding: "utf-8", maxBuffer: 1024 ** 3, stdio: ["ignore", "pipe", "pipe"] },
  );
  const { header, payload } = JSON.parse(out) as { header: object; payload: string };
  // A copy at offset 0, so typed views over `.buffer` are aligned.
  return { header, payload: new Uint8Array(Buffer.from(payload, "base64")) };
}
