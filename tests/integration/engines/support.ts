// What the engine specs share. Judging stays in helpers/judge.ts, bsim_read.py and Python's hashlib.
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "@playwright/test";
import type { ArtifactInfo, CanonicalStructure, RecipeInput, ResultManifest } from "@bstudio/contracts";
import type { ApiError } from "@bstudio/web-client";
import type { Result } from "@bstudio/domain-core";
import { api, read, settle, stored, submit, unwrap } from "../helpers/api.ts";
import { engineExec, ROOT, stack } from "../helpers/stack.ts";

export const scratch = (): string => mkdtempSync(join(tmpdir(), "bstudio-"));

export function python(code: string, args: string[] = [], stdin?: string): string {
  return execFileSync("uv", ["run", "--frozen", "--project", ROOT, "python", "-c", code, ...args], { encoding: "utf-8", input: stdin }).trim();
}

export const hashlib = (file: string): string =>
  python("import hashlib,sys;print(hashlib.sha256(open(sys.argv[1],'rb').read()).hexdigest())", [file]);

export async function arch(): Promise<string> {
  return /^BSTUDIO_ARCH=(.*)$/m.exec(await stack("env"))![1];
}

export async function addStructure(projectId: string, structure: CanonicalStructure): Promise<string> {
  return (await unwrap(api().createStructure(projectId, { source: "inline", structure, parentId: null }))).id;
}

/** Submits, waits, and requires the state. */
export async function run(projectId: string, input: RecipeInput, state = "succeeded", timeoutMs = 300_000): Promise<string> {
  const { attempt } = await submit(projectId, input);
  const last = await settle(attempt.id, timeoutMs);
  expect(last.state, `${input.action}: ${last.errorCode}`).toBe(state);
  return attempt.id;
}

export async function jobCount(projectId: string): Promise<number> {
  return (await unwrap(api().listJobs({ projectId }))).items.length;
}

/** The refusal of a call that must be refused. */
export async function refusal<T>(reply: Promise<Result<T, ApiError>>): Promise<ApiError> {
  const result = await reply;
  if (result.ok) throw new Error(`not refused: ${JSON.stringify(result.value)}`);
  return result.error;
}

export type Files = {
  dir: string;
  artifacts: ArtifactInfo[];
  manifest: ResultManifest;
  names: string[];
  /** The values of one array, read by bsim_read.py. */
  array(name: string): { shape: number[]; values: ArrayLike<number> };
};

const TYPED = { f64: Float64Array, f32: Float32Array, u32: Uint32Array, i32: Int32Array } as const;

export function arrayOf(file: string): { shape: number[]; values: ArrayLike<number> } {
  const { header, payload } = read(file);
  const { dtype, shape } = header as { dtype: keyof typeof TYPED; shape: number[] };
  return { shape, values: new TYPED[dtype](payload.buffer as ArrayBuffer) };
}

/** An attempt's files copied from the volume, their manifest checked by bsim_read.py. */
export async function files(attemptId: string): Promise<Files> {
  const dir = scratch();
  const artifacts = await stored(attemptId, dir);
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf-8")) as ResultManifest;
  // A vacancy formation is a summary only; the reader refuses an empty list, so nothing else may be stored.
  if (manifest.artifacts.length === 0) expect(artifacts.map((a) => a.name)).toEqual(["manifest.json"]);
  else execFileSync("python3", ["-I", `${ROOT}/tests/integration/py/bsim_read.py`, "manifest", dir]);
  return { dir, artifacts, manifest, names: artifacts.map((a) => a.name).sort(), array: (name) => arrayOf(join(dir, name)) };
}

export const summaryValue = (manifest: ResultManifest, name: string): number => {
  const entry = (manifest.summary as unknown as Record<string, { value: number } | undefined>)[name];
  expect(entry, `summary.${name}`).toBeDefined();
  return entry!.value;
};

/** The API serves the same digest and the same data bytes as the stored files. */
export async function expectApiServes(attemptId: string, stored: Files): Promise<void> {
  const client = api();
  const listed = await unwrap(client.listArtifacts(attemptId));
  expect(listed.artifacts.map((a) => a.name).sort()).toEqual(stored.names);
  for (const artifact of listed.artifacts) {
    const file = join(stored.dir, artifact.name);
    expect(artifact.sha256, artifact.name).toBe(hashlib(file));
    const rows = artifact.shape?.[0] ?? artifact.bytes;
    const expected = artifact.dtype === null ? readFileSync(file) : Buffer.from(read(file).payload);
    const chunk = Math.max(1, Math.floor(rows / Math.ceil(expected.length / 4_000_000 || 1)));
    const served: Buffer[] = [];
    for (let offset = 0; offset < rows; offset += chunk) {
      const reply = await fetch(client.artifactDataUrl(artifact.id, offset, Math.min(chunk, rows - offset)));
      expect(reply.status, artifact.name).toBe(200);
      served.push(Buffer.from(await reply.arrayBuffer()));
    }
    expect(Buffer.concat(served).equals(expected), `${artifact.name} bytes`).toBe(true);
  }
}

/** The exact config bytes the platform stored for an attempt. */
export async function configBytes(attemptId: string): Promise<Buffer> {
  const text = await stack("sql", `select encode(r.config, 'base64') from app.attempts a join app.jobs j on j.id = a.job_id
    join app.recipe_revisions r on r.id = j.recipe_id where a.id = '${attemptId}'`);
  return Buffer.from(text.replace(/\s/g, ""), "base64");
}

/** A directory holding the config and its input runs, laid out as the worker protocol wants `/in`. */
export async function workerInput(attemptId: string, inputs: RecipeInput["inputs"]) {
  const dir = join(scratch(), "in");
  mkdirSync(dir);
  const config = await configBytes(attemptId);
  writeFileSync(join(dir, "config.json"), config);
  const refs = [];
  for (const { name, attemptId: from } of inputs) {
    const into = join(dir, "inputs", name);
    await stored(from, into);
    refs.push({ name, ref: `inputs/${name}/manifest.json`, sha256: createHash("sha256").update(readFileSync(join(into, "manifest.json"))).digest("hex") });
  }
  const parsed = JSON.parse(config.toString("utf-8")) as { edition: string; execution: { memory_budget_mib: number } };
  const request = {
    protocol: "1.0", type: "request", request_id: randomUUID(), action: "run", job_id: "j", attempt_id: "a",
    config_ref: "config.json", config_sha256: createHash("sha256").update(config).digest("hex"), inputs: refs,
    memory_budget_mib: parsed.execution.memory_budget_mib,
  };
  return { dir, binary: parsed.edition === "materials" ? "bmat" : "bqchem", stdin: `${JSON.stringify(request)}\n` };
}

/** The worker command line; it refuses an output folder that is not empty. */
export const workerArgv = (binary: string): string[] => [`/opt/workers/${binary}`, "worker", "--in", "in", "--out", "out"];

/** True when the output ends with a succeeded terminal line. */
export function succeeded(stdout: string): boolean {
  const last = stdout.trim().split("\n").at(-1) ?? "";
  return last.includes('"type":"terminal"') && last.includes('"outcome":"succeeded"');
}

/** True when the worker, under `--as` bytes, ends with a succeeded terminal line. */
export async function workerSucceeds(input: Awaited<ReturnType<typeof workerInput>>, addressSpace: number): Promise<boolean> {
  const done = await engineExec(["prlimit", `--as=${addressSpace}`, "--", ...workerArgv(input.binary)],
    { stdin: input.stdin, put: { in: input.dir } });
  return done.code === 0 && succeeded(done.stdout);
}
