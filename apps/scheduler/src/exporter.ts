// Writes one export ZIP: artifacts are read in verified blocks and never held as a whole series.
import { createHash } from "node:crypto";
import { Zip, ZipDeflate } from "fflate";
import type { ResultManifest, Validity } from "@bstudio/contracts";
import { type DomainError, sha256Hex } from "@bstudio/domain-core/base";
import {
  chartIndices,
  chartPoints,
  type ChartSpec,
  type ExportEntry,
  type ExportRun,
  methodLine,
  planExport,
  replayInputLine,
  resolveLog,
} from "@bstudio/domain-core/export";
import {
  type Config,
  DTYPE_BYTES,
  type Log,
  lockStoreShared,
  makeStoreDir,
  objectPath,
  openVerified,
  placeFile,
  type Sql,
  type Tx,
} from "@bstudio/server-kit";
import { renderSvg } from "./charts.ts";
import { type InputRef, runRequest } from "./supervisor.ts";

export type ExportDeps = { readonly sql: Sql; readonly config: Config; readonly log: Log };

/** At start: an export left `running` was cut off; after three tries it stays failed. */
export async function resetExports(sql: Sql): Promise<void> {
  await sql`update app.exports set state = case when attempts >= 3 then 'failed' else 'queued' end, error_code = case when attempts >= 3 then 'attempts_exhausted' end where state = 'running'`;
}

export async function claimExport(sql: Sql): Promise<string | null> {
  const rows = await sql<{ id: string }[]>`
    update app.exports set state = 'running', attempts = attempts + 1 where id = (select id from app.exports where state = 'queued' order by created_at, id limit 1 for update skip locked) returning id`;
  return rows[0]?.id ?? null;
}

export async function expireExports(sql: Sql): Promise<void> {
  await sql`update app.exports set state = 'expired', sha256 = null, bytes = null where state = 'succeeded' and expires_at <= clock_timestamp()`;
}

class ExportError extends Error {
  constructor(readonly error: DomainError) {
    super(error.message);
  }
}

type Artifact = {
  name: string;
  kind: string;
  sha256: string;
  bytes: number;
  block_sha256: string[];
  dtype: keyof typeof DTYPE_BYTES | null;
  shape: (string | number)[] | null;
  payload_offset: number | null;
};

type Attempt = {
  id: string;
  job_id: string;
  action: string;
  validity: Validity | null;
  state: string;
  engine_version: string | null;
  worker_digest: string | null;
  config: Uint8Array;
  config_sha256: string;
  memory_budget_mib: number;
  inputs: { name: string; attemptId: string }[];
  resume_of: string | null;
  project_name: string;
  units: string;
  original_sha256: string | null;
  original_redistributable: boolean;
};

type Run = {
  readonly attempt: Attempt;
  readonly artifacts: Map<string, Artifact>;
  readonly manifest: ResultManifest | null;
  readonly originalBytes: number;
  /** Picked rows of each charted array, read once. */
  readonly picked: Map<string, Float64Array[]>;
};

async function verifiedStream(deps: ExportDeps, a: Artifact): Promise<ReadableStream<Uint8Array>> {
  const opened = await openVerified(deps.config.dataDir, a.sha256, a.block_sha256, 0, a.bytes);
  if (!opened.ok) {
    deps.log({ event: "artifact_integrity_failed", kind: a.kind, expected: a.sha256.slice(0, 12), actual: "" });
    throw new ExportError(opened.error);
  }
  return opened.value;
}

const artifactOf = (run: Run, name: string): Artifact => {
  const found = run.artifacts.get(name);
  if (found === undefined) throw new ExportError({ code: "integrity", message: `artifact ${name} is missing` });
  return found;
};

/** The rows of an array artifact, one at a time. */
async function* rows(deps: ExportDeps, a: Artifact): AsyncGenerator<Float64Array> {
  const shape = (a.shape ?? []).map(Number);
  const dtype = a.dtype!;
  const width = shape.slice(1).reduce((n, d) => n * d, 1);
  const rowBytes = width * DTYPE_BYTES[dtype];
  let skip = a.payload_offset!;
  let rest = new Uint8Array(0);
  let done = 0;
  for await (const chunk of await verifiedStream(deps, a)) {
    const data = chunk.subarray(Math.min(skip, chunk.length));
    skip -= chunk.length - data.length;
    const joined = new Uint8Array(rest.length + data.length);
    joined.set(rest);
    joined.set(data, rest.length);
    const view = new DataView(joined.buffer);
    let at = 0;
    for (; done < shape[0] && at + rowBytes <= joined.length; at += rowBytes, done++) {
      const row = new Float64Array(width);
      for (let i = 0; i < width; i++) {
        const offset = at + i * DTYPE_BYTES[dtype];
        row[i] = dtype === "f64"
          ? view.getFloat64(offset, true)
          : dtype === "f32"
          ? view.getFloat32(offset, true)
          : dtype === "u32"
          ? view.getUint32(offset, true)
          : view.getInt32(offset, true);
      }
      yield row;
    }
    rest = joined.slice(at);
  }
}

async function pickedRows(deps: ExportDeps, run: Run, name: string): Promise<Float64Array[]> {
  const known = run.picked.get(name);
  if (known !== undefined) return known;
  const a = artifactOf(run, name);
  const wanted = chartIndices(Number(a.shape![0]));
  const found: Float64Array[] = [];
  let index = 0;
  for await (const row of rows(deps, a)) {
    if (index++ === wanted[found.length]) found.push(row);
  }
  run.picked.set(name, found);
  return found;
}

/** Shortest text that reads back as the same double. */
const number = (v: number): string => Object.is(v, -0) ? "-0" : String(v);

const columnsOf = (run: Run, artifact: string): readonly string[] =>
  (artifact === "thermo.bsar" ? run.manifest?.summary.thermo_columns : run.manifest?.summary.trace_columns) ?? [];

async function* csv(deps: ExportDeps, run: Run, name: string, specs: readonly ChartSpec[]): AsyncGenerator<string> {
  const units = new Map<number, string>();
  for (const spec of specs.filter((s) => s.artifact === name)) {
    units.set(spec.xColumn, spec.x.units);
    units.set(spec.yColumn, spec.y.units);
  }
  yield columnsOf(run, name).map((c, i) => units.get(i) ? `${c} (${units.get(i)})` : c).join(",") + "\n";
  let text = "";
  for await (const row of rows(deps, artifactOf(run, name))) {
    text += Array.from(row, number).join(",") + "\n";
    if (text.length > 1 << 20) {
      yield text;
      text = "";
    }
  }
  yield text;
}

async function chart(deps: ExportDeps, run: Run, spec: ChartSpec) {
  const points = chartPoints(spec, await pickedRows(deps, run, spec.artifact));
  return { spec: resolveLog(spec, points), points };
}

function report(run: Run, entries: readonly ExportEntry[]): string {
  const { attempt, manifest } = run;
  const validity = attempt.validity ?? "invalid";
  const prefix = validity === "accepted" ? "" : "PARTIAL ";
  const lines = [
    `${prefix}${attempt.project_name}: ${attempt.action}, units ${attempt.units}, validity ${validity}`,
    "",
    `Method: ${methodLine(JSON.parse(new TextDecoder().decode(attempt.config)))}.`,
    "",
    `Run ${attempt.id}, state ${attempt.state}.`,
    "",
    "## Summary",
    "",
  ];
  for (const [name, value] of Object.entries(manifest?.summary ?? {})) {
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      lines.push(`- ${name}: ${number(value.value)} ${value.units}`);
    }
  }
  lines.push("", "## Limitations", "", ...(manifest?.limitations ?? []).map((l) => `- ${l}`));
  lines.push("", "## Charts", "");
  for (const e of entries) {
    if (e.kind === "chart_svg") lines.push(`- [${e.chart!.title}](charts/${e.chart!.file}.svg)`);
  }
  return lines.join("\n") + "\n";
}

async function citations(tx: Tx, runs: readonly Run[]): Promise<string> {
  const digests = runs.map((r) => r.attempt.worker_digest ?? "");
  const found = await tx<{ citation: string }[]>`
    select distinct citation from app.verifications where engine_digest = any(${digests}::text[]) order by citation`;
  const lines = new Set(found.map((f) => f.citation));
  for (const run of runs) {
    const basis = JSON.parse(new TextDecoder().decode(run.attempt.config)).basis;
    if (basis !== undefined) lines.add(`Basis set ${basis.name}, version ${basis.version}, source: ${basis.source}`);
  }
  return [...lines].map((l) => l + "\n").join("");
}

async function replay(tx: Tx, runs: readonly Run[]): Promise<string> {
  const parts = ["# Replay", "", "One process per run: the request line on stdin, events on stdout."];
  const included = new Set(runs.map((r) => r.attempt.id));
  for (const { attempt } of runs) {
    const sources: string[] = [];
    const wanted = [...attempt.inputs];
    if (attempt.resume_of !== null) wanted.push({ name: "previous", attemptId: attempt.resume_of });
    const inputs: InputRef[] = [];
    for (const input of wanted) {
      const [row] = await tx<{ sha256: string }[]>`
        select sha256 from app.artifacts where attempt_id = ${input.attemptId} and name = 'manifest.json'`;
      sources.push(replayInputLine(input.name, input.attemptId, row?.sha256 ?? null, included.has(input.attemptId)));
      if (row === undefined) continue; // the input run has been purged since
      inputs.push({ name: input.name, ref: `inputs/${input.name}/manifest.json`, sha256: row.sha256 });
    }
    const request = runRequest({
      jobId: attempt.job_id,
      attemptId: attempt.id,
      configSha256: attempt.config_sha256,
      inputs,
      memoryBudgetMib: attempt.memory_budget_mib,
    });
    const binary = attempt.action === "scf" || attempt.action === "field" ? "bqchem" : "bmat";
    parts.push(
      "",
      `## attempt-${attempt.id}`,
      "",
      `Engine version: ${attempt.engine_version}`,
      `Worker digest: ${attempt.worker_digest}`,
      "",
      "Command:",
      "",
      `    ${binary} worker --in /in --out /out`,
      "",
      "Request:",
      "",
      `    ${JSON.stringify(request)}`,
    );
    if (sources.length > 0) {
      parts.push("", "Inputs (copy every file of the source run into the folder named):", "", ...sources);
    }
  }
  return parts.join("\n") + "\n";
}

async function loadRun(deps: ExportDeps, tx: Tx, id: string): Promise<Run> {
  const [attempt] = await tx<Attempt[]>`
    select a.id, a.job_id, a.validity, a.state, a.engine_version, a.worker_digest, a.resume_of, r.action, r.config, r.config_sha256,
           r.memory_budget_mib, r.inputs, p.name as project_name, s.units, s.original_sha256, s.original_redistributable
      from app.attempts a join app.jobs j on j.id = a.job_id join app.projects p on p.id = j.project_id
      join app.recipe_revisions r on r.id = j.recipe_id join app.structure_revisions s on s.id = r.structure_id
     where a.id = ${id} and p.deleted_at is null`;
  if (attempt === undefined) throw new ExportError({ code: "not_found", message: "an exported run is gone" });
  const found = await tx<Artifact[]>`
    select name, kind, sha256, bytes, block_sha256, dtype, shape, payload_offset from app.artifacts where attempt_id = ${id} order by name`;
  const artifacts = new Map(found.map((a) => [a.name, a]));
  const listed = artifacts.get("manifest.json");
  const manifest = listed === undefined
    ? null
    : await new Response(await verifiedStream(deps, listed)).json() as ResultManifest;
  const originalBytes = attempt.original_sha256 === null
    ? 0
    : (await Deno.stat(objectPath(deps.config.dataDir, attempt.original_sha256))).size;
  return { attempt, artifacts, manifest, originalBytes, picked: new Map() };
}

const planned = (run: Run): ExportRun => ({
  attemptId: run.attempt.id,
  projectName: run.attempt.project_name,
  validity: run.attempt.validity,
  artifacts: [...run.artifacts.values()].map((a) => ({
    name: a.name,
    bytes: a.bytes,
    shape: a.shape?.map(Number) ?? null,
  })),
  summary: run.manifest?.summary ?? {},
  original: run.attempt.original_sha256 === null
    ? null
    : { bytes: run.originalBytes, redistributable: run.attempt.original_redistributable },
});

/** A ZIP written to `file` entry by entry; returns the digest of each entry. */
function zipWriter(file: Deno.FsFile) {
  const pending: Uint8Array[] = [];
  let failure: Error | null = null;
  const zip = new Zip((error, chunk) => {
    if (error) failure = error;
    else pending.push(chunk);
  });
  const flush = async () => {
    if (failure !== null) throw failure;
    for (const chunk of pending.splice(0)) {
      for (let done = 0; done < chunk.length;) done += await file.write(chunk.subarray(done));
    }
  };
  return {
    async add(path: string, content: AsyncIterable<Uint8Array | string> | Iterable<Uint8Array | string>): Promise<string> {
      const entry = new ZipDeflate(path);
      zip.add(entry);
      const hash = createHash("sha256");
      for await (const part of content) {
        const bytes = typeof part === "string" ? new TextEncoder().encode(part) : part;
        hash.update(bytes);
        entry.push(bytes);
        await flush();
      }
      entry.push(new Uint8Array(0), true);
      await flush();
      return hash.digest("hex");
    },
    async end() {
      zip.end();
      await flush();
    },
  };
}

async function writeZip(deps: ExportDeps, tx: Tx, attemptIds: readonly string[], file: Deno.FsFile): Promise<void> {
  const runs: Run[] = [];
  for (const id of attemptIds) runs.push(await loadRun(deps, tx, id));
  const plan = planExport(runs.map(planned));
  if (!plan.ok) throw new ExportError(plan.error);
  const specs = (run: Run) =>
    plan.value.filter((e) => e.attemptId === run.attempt.id && e.kind === "chart_svg").map((e) => e.chart!);

  const zip = zipWriter(file);
  const sums: string[] = [];
  // checksums.sha256 covers every other entry, so it is written last.
  const ordered = [...plan.value].sort((a, b) => Number(a.kind === "checksums") - Number(b.kind === "checksums"));
  for (const entry of ordered) {
    const run = runs.find((r) => r.attempt.id === entry.attemptId)!;
    let content: AsyncIterable<Uint8Array | string> | (Uint8Array | string)[];
    switch (entry.kind) {
      case "config":
        content = [run.attempt.config];
        break;
      case "artifact":
        content = await verifiedStream(deps, artifactOf(run, entry.artifact!));
        break;
      case "csv":
        content = csv(deps, run, entry.artifact!, specs(run));
        break;
      case "chart_svg": {
        const { spec, points } = await chart(deps, run, entry.chart!);
        content = [renderSvg(spec, points)];
        break;
      }
      case "chart_json":
        content = [JSON.stringify(await chart(deps, run, entry.chart!))];
        break;
      case "report":
        content = [report(run, plan.value.filter((e) => e.attemptId === run.attempt.id))];
        break;
      case "original": {
        const sha256 = run.attempt.original_sha256!;
        const original = await Deno.open(objectPath(deps.config.dataDir, sha256));
        const hash = createHash("sha256");
        for await (const part of original.readable) hash.update(part);
        if (hash.digest("hex") !== sha256) {
          throw new ExportError({ code: "integrity", message: "the uploaded original is damaged" });
        }
        content = (await Deno.open(objectPath(deps.config.dataDir, sha256))).readable;
        break;
      }
      case "original_digest":
        content = [`${run.attempt.original_sha256}  original\n`];
        break;
      case "citations":
        content = [await citations(tx, runs)];
        break;
      case "replay":
        content = [await replay(tx, runs)];
        break;
      case "checksums":
        content = [sums.join("")];
        break;
    }
    const digest = await zip.add(entry.path, content);
    sums.push(`${digest}  ${entry.path}\n`);
  }
  await zip.end();
}

/** Runs one claimed export. A failure puts it back in the queue, and after three tries fails it. */
export async function runExport(id: string, deps: ExportDeps): Promise<void> {
  const started = performance.now();
  const logState = (state: string, code: string | null, bytes: number | null) =>
    deps.log({ event: "export_state", state, code, bytes, duration_ms: Math.round(performance.now() - started) });
  try {
    const bytes = await deps.sql.begin(async (tx) => {
      // Before anything goes to tmp/: the sweep empties it only when it holds this lock alone.
      await lockStoreShared(tx);
      const [row] = await tx<{ attempt_ids: string[] }[]>`
        select attempt_ids from app.exports where id = ${id} and state = 'running'`;
      if (row === undefined) return null;
      await makeStoreDir(`${deps.config.dataDir}/tmp`);
      const temp = `${deps.config.dataDir}/tmp/${crypto.randomUUID()}`;
      try {
        const file = await Deno.open(temp, { write: true, createNew: true, mode: 0o640 });
        try {
          await writeZip(deps, tx, row.attempt_ids, file);
        } finally {
          file.close();
        }
        const placed = await placeFile(tx, deps.config.dataDir, (await Deno.open(temp)).readable);
        if (!placed.ok) throw new ExportError(placed.error);
        await tx`
          update app.exports set state = 'succeeded', sha256 = ${placed.value.sha256}, bytes = ${placed.value.bytes}, expires_at = clock_timestamp() + interval '24 hours', error_code = null
           where id = ${id} and state = 'running'`;
        return placed.value.bytes;
      } finally {
        await Deno.remove(temp).catch(() => {});
      }
    });
    if (bytes !== null) logState("succeeded", null, bytes as number);
  } catch (e) {
    const code = e instanceof ExportError ? e.error.code : "unavailable";
    if (!(e instanceof ExportError)) {
      const message = e instanceof Error ? e.message : String(e);
      deps.log({ event: "internal_error", fingerprint: (await sha256Hex(message)).slice(0, 12) });
    }
    const [row] = await deps.sql<{ state: string }[]>`
      update app.exports set state = case when attempts >= 3 then 'failed' else 'queued' end, error_code = ${code} where id = ${id} and state = 'running' returning state`;
    if (row !== undefined) logState(row.state, code, null);
  }
}
