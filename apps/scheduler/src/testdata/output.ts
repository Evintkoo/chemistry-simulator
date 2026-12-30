// Real worker output written by hand: files, a manifest and the terminal line that names it.
import { createHash } from "node:crypto";
import type { AttemptState } from "@bstudio/contracts";
import { writeBsar } from "../../../../tests/backend/helpers/bsar.ts";
import type { World } from "../../../../tests/backend/helpers/world.ts";
import type { CommitDeps } from "../commit.ts";
import type { Checkpoint } from "../crash.ts";
import type { TerminalLine } from "../run-worker.ts";
import type { WorkerResult } from "../supervisor.ts";

export const sha = (bytes: Uint8Array | string): string => createHash("sha256").update(bytes).digest("hex");

export type OutputFile = {
  path: string;
  kind: string;
  bytes: Uint8Array;
  dtype: string;
  shape: number[];
  units: string;
};

const array = (path: string, kind: string, shape: number[], units: string, values: number[]): OutputFile => ({
  path,
  kind,
  bytes: writeBsar(kind, "f64", shape, units, values),
  dtype: "f64",
  shape,
  units,
});

const plain = (path: string, kind: string, text: string): OutputFile => ({
  path,
  kind,
  bytes: new TextEncoder().encode(text),
  dtype: "",
  shape: [],
  units: "",
});

export const probeFiles = (): OutputFile[] => [
  array("positions.bsar", "positions", [1, 2, 3], "sigma", [0, 0, 0, 1.5, 0, 0]),
  array("forces.bsar", "forces", [2, 3], "epsilon/sigma", [1, 0, 0, -1, 0, 0]),
  plain("checkpoint.bin", "checkpoint", "abc"),
  plain("diagnostics.jsonl", "diagnostics", "{}\n"),
];

export type Outcome = "succeeded" | "nonconverged" | "failed" | "cancelled";

export function manifestOf(configSha256: string, files: readonly OutputFile[], outcome: Outcome, validity: string) {
  return {
    schema: "manifest/1",
    engine: { name: "blood-probe", version: "0.1.0", git: "x", blood_version: "0.0.27", target: "linux-arm64" },
    config_sha256: configSha256,
    inputs: [],
    seed: 1,
    backend: "scalar",
    threads: 1,
    outcome,
    validity,
    artifacts: files.map((f) => ({
      name: f.path.replace(/\..*$/, ""),
      kind: f.kind,
      path: f.path,
      sha256: sha(f.bytes),
      bytes: f.bytes.length,
      dtype: f.dtype,
      shape: f.shape,
      units: f.units,
    })),
    summary: { energy_total: { value: -0.5, units: "epsilon" } },
    limitations: ["two-particle probe, not a simulation"],
  };
}

export const terminalLine = (outcome: Outcome, manifestSha256: string | null): TerminalLine => ({
  protocol: "1.0",
  type: "terminal",
  job_id: "j",
  attempt_id: "a",
  seq: 1,
  outcome,
  error: outcome === "failed" ? { code: "non_finite", message: "x" } : null,
  manifest_ref: manifestSha256 === null ? null : "manifest.json",
  manifest_sha256: manifestSha256,
});

/** Writes files and `manifest.json` into `outDir`; returns the manifest's digest. */
export async function writeOutput(outDir: string, files: readonly OutputFile[], manifest: unknown): Promise<string> {
  await Deno.mkdir(outDir, { recursive: true });
  for (const f of files) await Deno.writeFile(`${outDir}/${f.path}`, f.bytes);
  const text = JSON.stringify(manifest);
  await Deno.writeTextFile(`${outDir}/manifest.json`, text);
  return sha(text);
}

export type Attempt = { id: string; projectId: string; configSha256: string };

/** A job with one attempt in `state`, with the flags the real transitions would have set. */
export async function seedAttempt(world: World, state: AttemptState, action = "probe"): Promise<Attempt> {
  const seeded = await world.seedProbeRecipe({ action });
  const key = crypto.randomUUID();
  const [{ id: jobId }] = await world.sql<{ id: string }[]>`
    insert into app.jobs (project_id, recipe_id, idempotency_key, request_sha256)
    values (${seeded.projectId}, ${seeded.recipeId}, ${key}, ${key}) returning id`;
  const validity = ["failed", "interrupted"].includes(state) ? "invalid" : null;
  const cancelled = state === "cancelling" || state === "cancelled";
  const [{ id }] = await world.sql<{ id: string }[]>`
    insert into app.attempts (job_id, attempt_no, state, seq, validity, cancel_requested_at)
    values (${jobId}, 1, ${state}, 1, ${validity}, case when ${cancelled}::boolean then clock_timestamp() end) returning id`;
  const [{ config_sha256 }] = await world.sql<{ config_sha256: string }[]>`
    select config_sha256 from app.recipe_revisions where id = ${seeded.recipeId}`;
  return { id, projectId: seeded.projectId, configSha256: config_sha256 };
}

export const commitDeps = (world: World, checkpoint: Checkpoint = () => {}): CommitDeps => ({
  sql: world.sql,
  config: world.config,
  log: world.log,
  checkpoint,
});

/** Output in the attempt's work directory and the `WorkerResult` the supervisor would return for it. */
export async function workerResult(
  world: World,
  attempt: Attempt,
  state: WorkerResult["state"],
  o: { files?: OutputFile[]; manifest?: boolean; validity?: string } = {},
): Promise<WorkerResult> {
  const outDir = `${world.workDir}/${attempt.id}/out`;
  const files = o.files ?? probeFiles();
  const outcome: Outcome = state === "interrupted" ? "succeeded" : state;
  const validity = o.validity ?? (outcome === "succeeded" ? "accepted" : "partial");
  let digest: string | null = null;
  if (o.manifest ?? true) {
    digest = await writeOutput(outDir, files, manifestOf(attempt.configSha256, files, outcome, validity));
  } else {
    await Deno.mkdir(outDir, { recursive: true });
  }
  return {
    state,
    code: state === "failed" ? "non_finite" : null,
    outDir,
    terminal: state === "interrupted" ? null : terminalLine(outcome, digest),
    wallMs: 5,
    rssPeakMib: 1,
  };
}

export async function attemptRow(world: World, id: string) {
  const [row] = await world.sql<{ state: string; validity: string | null; error_code: string | null }[]>`
    select state, validity, error_code from app.attempts where id = ${id}`;
  return row;
}

export async function artifactNames(world: World, id: string): Promise<string[]> {
  const rows = await world.sql<{ name: string }[]>`select name from app.artifacts where attempt_id = ${id}`;
  return rows.map((r) => r.name).sort();
}
