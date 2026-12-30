// One real Postgres database per test file, real temporary directories, real scheduler process.
import { canonicalize, type Json, sha256Hex } from "@bstudio/domain-core/base";
import {
  type Config,
  connect,
  type Engine,
  loadConfig,
  lockStoreShared,
  migrate,
  placeFile,
  readBsarHeader,
  type Sql,
} from "@bstudio/server-kit";
import { captureLogs } from "./logs.ts";

export const REPO = new URL("../../../", import.meta.url).pathname.replace(/\/$/, "");
export const MIGRATIONS = `${REPO}/database/migrations`;

const arch = Deno.build.arch === "aarch64" ? "arm64" : "amd64";
export const PROBE = Deno.env.get("BSTUDIO_PROBE") ??
  `${REPO}/dist/bin/${Deno.build.os === "darwin" ? "macos" : "linux"}-${arch}/blood-probe`;

export type ProbeOptions = {
  holdMs?: number;
  finish?: string;
  wallLimitS?: number;
  outputBytes?: number;
  memoryBudgetMib?: number;
  extraArtifactBytes?: number;
  seed?: number;
  action?: string;
  edition?: "materials" | "quantum";
  projectId?: string;
};

export type ResultFile = { name: string; kind?: string; bytes: Uint8Array };

export type Seeded = { projectId: string; structureId: string; recipeId: string };

export type SeededResult = Seeded & { jobId: string; attemptId: string; artifacts: Record<string, string> };

export type Spawned = {
  child: Deno.ChildProcess;
  lines: string[];
  status: Promise<Deno.CommandStatus>;
  stop(): Promise<Deno.CommandStatus>;
};

const bytesStream = (bytes: Uint8Array) => new Blob([bytes as Uint8Array<ArrayBuffer>]).stream();

async function probeDigest(): Promise<string> {
  try {
    return `sha256:${await sha256Hex(await Deno.readFile(PROBE))}`;
  } catch (e) {
    if (!(e instanceof Deno.errors.NotFound)) throw e;
    return `sha256:${"0".repeat(64)}`; // API tests need no binary
  }
}

/** A database named after the test file (`import.meta.url`), migrated, plus data and work directories. */
export async function makeWorld(testFileUrl: string, options: { migrate?: boolean } = {}) {
  const base = Deno.env.get("DATABASE_URL");
  if (!base) throw new Error("DATABASE_URL is not set");
  const name = "t_" + testFileUrl.split("/").slice(-1)[0].replace(/\.ts$/, "").replace(/[^a-z0-9]/gi, "_").toLowerCase();
  const admin = connect(base, { max: 1 });
  await admin.unsafe(`drop database if exists ${name} with (force)`);
  await admin.unsafe(`create database ${name}`);
  await admin.end();
  const url = new URL(base);
  url.pathname = `/${name}`;
  const databaseUrl = url.toString();

  const root = await Deno.makeTempDir({ prefix: "bstudio-" });
  const dataDir = `${root}/data`;
  const workDir = `${root}/work`;
  await Deno.mkdir(dataDir);
  await Deno.mkdir(workDir);
  const digest = await probeDigest();
  const engines: Engine[] = (["materials", "quantum"] as const).map((edition) => ({
    edition,
    path: PROBE,
    digest,
    engineVersion: "0.1.0",
    features: ["md", "mc", "relax", "analyze", "resume", "scf", "field"],
  }));
  const writeEngines = async (list: readonly Engine[] = engines, engineMemoryMib = 4096, slots = 1) => {
    await Deno.writeTextFile(`${dataDir}/engines.json`, JSON.stringify({ engines: list, slots, engineMemoryMib }));
  };
  await writeEngines();
  const workersFile = `${root}/workers.json`;
  await Deno.writeTextFile(workersFile, JSON.stringify(engines.map(({ edition, path }) => ({ edition, path }))));

  const env: Record<string, string> = {
    DATABASE_URL: databaseUrl,
    BSTUDIO_DATA_DIR: dataDir,
    BSTUDIO_WORK_DIR: workDir,
    BSTUDIO_WORKERS_FILE: workersFile,
    BSTUDIO_LISTEN: "127.0.0.1:8080",
    LOG_LEVEL: "debug",
    APP_VERSION: "test",
  };
  const loaded = loadConfig(env);
  if (!loaded.ok) throw new Error(loaded.error.message);
  const config: Config = loaded.value;
  const sql: Sql = connect(databaseUrl);
  if (options.migrate !== false) await migrate(sql, MIGRATIONS);
  const children: Spawned[] = [];

  async function seedProbeRecipe(o: ProbeOptions = {}): Promise<Seeded> {
    const edition = o.edition ?? "materials";
    const projectId = o.projectId ??
      (await sql<{ id: string }[]>`insert into app.projects (edition, name) values (${edition}, 'seeded') returning id`)[0]
        .id;
    const structure = new TextEncoder().encode("{}");
    const [{ id: structureId }] = await sql<{ id: string }[]>`
      insert into app.structure_revisions (project_id, sha256, canonical, atom_count, units)
      values (${projectId}, ${await sha256Hex(structure)}, ${structure}, 2, 'lj_reduced') returning id`;
    const probe: Json = {
      schema_version: "1.0",
      edition: "probe",
      action: "lj_pair",
      units: "lj_reduced",
      seed: o.seed ?? 1,
      model: { sigma: 1, epsilon: 1, cutoff: 2.5, cutoff_mode: "force_shift" },
      positions: [[0, 0, 0], [1.5, 0, 0]],
      hold_ms: o.holdMs ?? 0,
      finish: o.finish ?? "succeeded",
      extra_artifact_bytes: o.extraArtifactBytes ?? 0,
    };
    const text = canonicalize(probe);
    if (!text.ok) throw new Error(text.error.message);
    const config = new TextEncoder().encode(text.value);
    const estimate = {
      memoryMib: o.memoryBudgetMib ?? 64,
      outputBytes: o.outputBytes ?? 8 * 1024 * 1024,
      wallLimitS: o.wallLimitS ?? 3600,
      aoCount: null,
    };
    const [{ id: recipeId }] = await sql<{ id: string }[]>`
      insert into app.recipe_revisions (project_id, structure_id, action, config, config_sha256, estimate, memory_budget_mib)
      values (${projectId}, ${structureId}, ${o.action ?? "probe"}, ${config}, ${await sha256Hex(config)}, ${sql.json(estimate)}::jsonb, ${estimate.memoryMib}) returning id`;
    return { projectId, structureId, recipeId };
  }

  /** A finished (or `state`) attempt whose files are written to the store. */
  async function seedResult(
    files: readonly ResultFile[],
    o: ProbeOptions & { state?: string; validity?: string } = {},
  ): Promise<SeededResult> {
    const seeded = await seedProbeRecipe(o);
    const state = o.state ?? "succeeded";
    const validity = o.validity ??
      (state === "succeeded" ? "accepted" : ["failed", "interrupted"].includes(state) ? "invalid" : null);
    return await sql.begin(async (tx) => {
      const key = crypto.randomUUID();
      const [{ id: jobId }] = await tx<{ id: string }[]>`
        insert into app.jobs (project_id, recipe_id, idempotency_key, request_sha256)
        values (${seeded.projectId}, ${seeded.recipeId}, ${key}, ${key}) returning id`;
      const [{ id: attemptId }] = await tx<{ id: string }[]>`
        insert into app.attempts (job_id, attempt_no, state, seq, validity, engine_version, worker_digest, wall_ms)
        values (${jobId}, 1, ${state}, 1, ${validity}, '0.1.0', ${digest}, 5) returning id`;
      await tx`insert into app.events (attempt_id, seq, kind, body) values (${attemptId}, 1, 'terminal', ${
        tx.json({ type: "terminal", state, validity, code: null })
      }::jsonb)`;
      await lockStoreShared(tx);
      const artifacts: Record<string, string> = {};
      for (const file of files) {
        const placed = await placeFile(tx, dataDir, bytesStream(file.bytes));
        if (!placed.ok) throw new Error(placed.error.message);
        const header = file.name.endsWith(".bsar") ? readBsarHeader(file.bytes) : null;
        if (header !== null && !header.ok) throw new Error(header.error.message);
        const head = header === null ? null : header.value;
        const [{ id }] = await tx<{ id: string }[]>`
          insert into app.artifacts (attempt_id, name, kind, sha256, bytes, block_sha256, dtype, shape, payload_offset, units, validity)
          values (${attemptId}, ${file.name}, ${file.kind ?? file.name.replace(/\..*$/, "")}, ${placed.value.sha256}, ${placed.value.bytes},
                  ${placed.value.blocks}, ${head?.dtype ?? null}, ${head === null ? null : [...head.shape]}, ${head?.payloadOffset ?? null},
                  ${head?.units ?? null}, ${validity ?? "partial"}) returning id`;
        artifacts[file.name] = id;
      }
      return { ...seeded, jobId, attemptId, artifacts };
    }) as SeededResult;
  }

  /** Starts the real scheduler (or `script`, such as crash-main.ts) as its own process. */
  function runScheduler(o: { script?: string; env?: Record<string, string> } = {}): Spawned {
    const coverage = Deno.env.get("DENO_COVERAGE_DIR");
    const child = new Deno.Command(Deno.execPath(), {
      args: ["run", "--frozen", "-A", o.script ?? `${REPO}/apps/scheduler/src/main.ts`],
      cwd: REPO,
      env: { ...env, ...(coverage ? { DENO_COVERAGE_DIR: coverage } : {}), ...o.env },
      stdout: "piped",
      stderr: "inherit",
    }).spawn();
    const lines: string[] = [];
    const drained = (async () => {
      let rest = "";
      for await (const text of child.stdout.pipeThrough(new TextDecoderStream())) {
        const parts = (rest + text).split("\n");
        rest = parts.pop()!;
        lines.push(...parts);
      }
    })();
    const status = child.status.then(async (s) => {
      await drained;
      return s;
    });
    let exited = false;
    status.then(() => exited = true);
    const spawned: Spawned = {
      child,
      lines,
      status,
      stop() {
        if (!exited) child.kill("SIGTERM");
        return status;
      },
    };
    children.push(spawned);
    return spawned;
  }

  /** Starts the real API process on `port`. */
  function runApi(port: number, extra: Record<string, string> = {}): Spawned {
    return runScheduler({
      script: `${REPO}/apps/api/src/main.ts`,
      env: { BSTUDIO_PORT: String(port), BSTUDIO_LISTEN: `127.0.0.1:${port}`, ...extra },
    });
  }

  /** Empties every table of this test's own database. */
  async function reset(): Promise<void> {
    await sql`truncate app.events, app.artifacts, app.attempts, app.jobs, app.studies, app.comparisons, app.exports,
      app.drafts, app.recipe_revisions, app.structure_revisions, app.projects, app.verifications`;
    await sql`update app.preferences set value = '{"theme":"system","numberFormat":"auto"}', row_version = 1`;
  }

  async function close(): Promise<void> {
    await Promise.all(children.map((c) => c.stop()));
    await sql.end();
    await Deno.remove(root, { recursive: true });
  }

  return {
    sql,
    databaseUrl,
    root,
    dataDir,
    workDir,
    env,
    config,
    engines,
    writeEngines,
    ...captureLogs(),
    seedProbeRecipe,
    seedResult,
    runScheduler,
    runApi,
    reset,
    close,
  };
}

export type World = Awaited<ReturnType<typeof makeWorld>>;
