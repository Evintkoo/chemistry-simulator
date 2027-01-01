import assert from "node:assert/strict";
import { lockStoreShared, objectPath } from "@bstudio/server-kit";
import { claimExport, expireExports, type ExportDeps, resetExports, runExport } from "./exporter.ts";
import { sweep } from "./sweep.ts";
import { assertEvent } from "../../../tests/backend/helpers/logs.ts";
import { writeBsar } from "../../../tests/backend/helpers/bsar.ts";
import { makeWorld, type SeededResult, type World } from "../../../tests/backend/helpers/world.ts";
import { manifestOf, type OutputFile, sha } from "./testdata/output.ts";

const ROWS = 20000;
const COLUMNS = ["step", "potential", "total"];
/** Row i, column j, by formula; includes -0 and a gap. */
const value = (i: number, j: number) => j === 0 ? i : i === 0 && j === 1 ? -0 : i === 1 && j === 2 ? NaN : Math.sin(i) / j;

const thermo = (): OutputFile => ({
  path: "thermo.bsar",
  kind: "thermo",
  bytes: writeBsar(
    "thermo",
    "f64",
    [ROWS, 3],
    "reduced",
    Array.from({ length: ROWS * 3 }, (_, k) => value(Math.floor(k / 3), k % 3)),
  ),
  dtype: "f64",
  shape: [ROWS, 3],
  units: "reduced",
});

async function seedRun(world: World, validity: "accepted" | "partial"): Promise<SeededResult> {
  const file = thermo();
  const manifest = manifestOf("c".repeat(64), [file], "succeeded", validity);
  Object.assign(manifest.summary, { thermo_columns: COLUMNS });
  return await world.seedResult(
    [{ name: file.path, kind: file.kind, bytes: file.bytes }, {
      name: "manifest.json",
      kind: "manifest",
      bytes: new TextEncoder().encode(JSON.stringify(manifest)),
    }],
    { validity },
  );
}

async function queueExport(world: World, attemptId: string): Promise<string> {
  const [{ id }] = await world.sql<{ id: string }[]>`
    insert into app.exports (attempt_ids, idempotency_key, request_sha256)
    values (${[attemptId]}::uuid[], ${crypto.randomUUID()}, 'x') returning id`;
  return id;
}

const depsOf = (world: World): ExportDeps => ({ sql: world.sql, config: world.config, log: world.log });

async function exportRow(world: World, id: string) {
  const [row] = await world.sql<
    { state: string; sha256: string | null; error_code: string | null; attempts: number }[]
  >`select state, sha256, error_code, attempts from app.exports where id = ${id}`;
  return row;
}

async function withWorld(run: (world: World) => Promise<void>): Promise<void> {
  const world = await makeWorld(import.meta.url);
  try {
    await run(world);
  } finally {
    await world.close();
  }
}

/** Unpacks with Python's zipfile, which shares no code with the writer. */
async function unzip(zip: string, into: string): Promise<string[]> {
  const code = "import sys,zipfile,json;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;" +
    "z.extractall(sys.argv[2]);print(json.dumps(z.namelist()))";
  const out = await new Deno.Command("python3", { args: ["-I", "-c", code, zip, into] }).output();
  assert.ok(out.success, new TextDecoder().decode(out.stderr));
  return JSON.parse(new TextDecoder().decode(out.stdout));
}

Deno.test("the package lists, checksums and reproduces the run", () =>
  withWorld(async (world) => {
    const run = await seedRun(world, "partial");
    const id = await queueExport(world, run.attemptId);
    assert.equal(await claimExport(world.sql), id);
    await runExport(id, depsOf(world));
    const row = await exportRow(world, id);
    assert.equal(row.state, "succeeded");
    assertEvent(world.lines, "export_state", { state: "succeeded" });

    const dir = await Deno.makeTempDir();
    try {
      const names = await unzip(objectPath(world.dataDir, row.sha256!), dir);
      const base = `attempt-${run.attemptId}`;
      assert.deepEqual(names.sort(), [
        ...["config.json", "manifest.json", "thermo.bsar", "thermo.csv", "report.md"],
        ...["potential", "total"].flatMap((c) => [`charts/thermo_${c}.json`, `charts/thermo_${c}.svg`]),
      ].map((n) => `${base}/${n}`).concat("citations.txt", "checksums.sha256", "REPLAY.md").sort());

      const sums = (await Deno.readTextFile(`${dir}/checksums.sha256`)).trimEnd().split("\n").map((l) => l.split("  "));
      assert.deepEqual(sums.map((s) => s[1]).sort(), names.filter((n) => n !== "checksums.sha256").sort());
      for (const [digest, name] of sums) assert.equal(sha(await Deno.readFile(`${dir}/${name}`)), digest, name);

      const csv = (await Deno.readTextFile(`${dir}/${base}/thermo.csv`)).trimEnd().split("\n");
      assert.equal(csv[0], "step (1),potential (epsilon),total (epsilon)");
      assert.equal(csv.length, ROWS + 1);
      csv.slice(1).forEach((line, i) => {
        line.split(",").forEach((text, j) => assert.ok(Object.is(Number(text), value(i, j)), `row ${i} column ${j}`));
      });

      const report = (await Deno.readTextFile(`${dir}/${base}/report.md`)).split("\n");
      assert.ok(report[0].startsWith("PARTIAL "), report[0]);
      assert.ok(report[0].endsWith("units lj_reduced, validity partial"), report[0]);
      assert.ok(report.includes("- energy_total: -0.5 epsilon"));
      assert.ok(report.includes("- two-particle probe, not a simulation"));

      const chart = JSON.parse(await Deno.readTextFile(`${dir}/${base}/charts/thermo_potential.json`));
      assert.ok(chart.spec.title.includes("shown 5000 of 20000"), chart.spec.title);
      assert.equal(chart.points.length, 5000);
      chart.points.forEach(([x, y]: [number, number], k: number) => {
        const at = Math.floor((k * (ROWS - 1)) / 4999);
        assert.equal(x, at);
        assert.equal(y, value(at, 1) + 0); // JSON has no -0
      });

      const replay = await Deno.readTextFile(`${dir}/REPLAY.md`);
      assert.ok(replay.includes("bmat worker --in /in --out /out"));
      assert.ok(replay.includes(`"attempt_id":"${run.attemptId}"`));
      assert.ok(replay.includes("Engine version: 0.1.0"));
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  }));

Deno.test("the uploaded original goes in whole, or only as its digest when restricted", () =>
  withWorld(async (world) => {
    for (const redistributable of [true, false]) {
      const run = await seedRun(world, "accepted");
      const original = new TextEncoder().encode("2\nH2\nH 0 0 0\nH 0 0 1\n");
      // Revisions are immutable, so the original arrives as a new revision the recipe points at.
      const [{ id: structureId }] = await world.sql<{ id: string }[]>`
        insert into app.structure_revisions (project_id, sha256, canonical, atom_count, units, original_sha256, original_redistributable)
        values (${run.projectId}, ${sha("{}")}, ${new TextEncoder().encode("{}")}, 2, 'lj_reduced', ${sha(original)}, ${redistributable}) returning id`;
      const [{ id: recipeId }] = await world.sql<{ id: string }[]>`
        insert into app.recipe_revisions (project_id, structure_id, action, config, config_sha256, estimate, memory_budget_mib)
        select project_id, ${structureId}, action, config, config_sha256, estimate, memory_budget_mib from app.recipe_revisions where id = ${run.recipeId} returning id`;
      await world.sql`update app.jobs set recipe_id = ${recipeId} where id = ${run.jobId}`;
      await Deno.mkdir(`${world.dataDir}/objects/${sha(original).slice(0, 2)}`, { recursive: true });
      await Deno.writeFile(objectPath(world.dataDir, sha(original)), original);

      const id = await queueExport(world, run.attemptId);
      await claimExport(world.sql);
      await runExport(id, depsOf(world));
      const dir = await Deno.makeTempDir();
      try {
        const names = await unzip(objectPath(world.dataDir, (await exportRow(world, id)).sha256!), dir);
        const base = `attempt-${run.attemptId}/input/original`;
        assert.equal(names.includes(base), redistributable);
        assert.equal(names.includes(`${base}.sha256`), !redistributable);
        const text = await Deno.readTextFile(`${dir}/${base}${redistributable ? "" : ".sha256"}`);
        assert.equal(text, redistributable ? new TextDecoder().decode(original) : `${sha(original)}  original\n`);
        const report = await Deno.readTextFile(`${dir}/attempt-${run.attemptId}/report.md`);
        assert.ok(!report.startsWith("PARTIAL"));
      } finally {
        await Deno.remove(dir, { recursive: true });
      }
    }
  }));

Deno.test("a damaged artifact fails the export after three tries", () =>
  withWorld(async (world) => {
    const run = await seedRun(world, "accepted");
    const id = await queueExport(world, run.attemptId);
    const path = objectPath(world.dataDir, sha(thermo().bytes));
    const bytes = await Deno.readFile(path);
    bytes[200] ^= 1;
    await Deno.writeFile(path, bytes);
    for (let attempt = 1; attempt <= 3; attempt++) {
      assert.equal(await claimExport(world.sql), id);
      await runExport(id, depsOf(world));
      assert.equal((await exportRow(world, id)).state, attempt < 3 ? "queued" : "failed");
    }
    assert.equal((await exportRow(world, id)).error_code, "integrity");
    assert.equal(await claimExport(world.sql), null);
    assertEvent(world.lines, "artifact_integrity_failed", { kind: "thermo" });
  }));

Deno.test("an exporter cut off three times ends failed", () =>
  withWorld(async (world) => {
    const id = await queueExport(world, (await seedRun(world, "accepted")).attemptId);
    for (let attempt = 1; attempt <= 3; attempt++) {
      assert.equal(await claimExport(world.sql), id);
      await resetExports(world.sql);
      assert.equal((await exportRow(world, id)).state, attempt < 3 ? "queued" : "failed");
    }
    assert.equal((await exportRow(world, id)).error_code, "attempts_exhausted");
  }));

Deno.test("an expired export loses its file at the next sweep, and a sweep skips while one is written", () =>
  withWorld(async (world) => {
    const id = await queueExport(world, (await seedRun(world, "accepted")).attemptId);
    await claimExport(world.sql);
    await runExport(id, depsOf(world));
    const path = objectPath(world.dataDir, (await exportRow(world, id)).sha256!);
    await world.sql.begin(async (tx) => {
      await lockStoreShared(tx);
      assert.equal(await sweep(world.sql, world.dataDir, new Date()), 0);
    });
    await expireExports(world.sql);
    assert.equal((await exportRow(world, id)).state, "succeeded");
    await world.sql`update app.exports set expires_at = clock_timestamp() where id = ${id}`;
    await expireExports(world.sql);
    assert.equal((await exportRow(world, id)).state, "expired");
    await sweep(world.sql, world.dataDir, new Date());
    await assert.rejects(Deno.stat(path), Deno.errors.NotFound);
  }));

/** Points the run's job at a new revision like its own, with the given changes (revisions are immutable). */
async function reRecipe(
  world: World,
  run: SeededResult,
  o: { config?: string; action?: string; inputs?: { name: string; attemptId: string }[] },
) {
  const config = o.config === undefined ? null : new TextEncoder().encode(o.config);
  const [{ id }] = await world.sql<{ id: string }[]>`
    insert into app.recipe_revisions (project_id, structure_id, action, config, config_sha256, inputs, estimate, memory_budget_mib)
    select project_id, structure_id, coalesce(${o.action ?? null}::text, action), coalesce(${config}::bytea, config),
           coalesce(${o.config === undefined ? null : sha(o.config)}::text, config_sha256), ${world.sql.json(o.inputs ?? [])}::jsonb,
           estimate, memory_budget_mib
      from app.recipe_revisions where id = ${run.recipeId} returning id`;
  await world.sql`update app.jobs set recipe_id = ${id} where id = ${run.jobId}`;
}

/** Queues and runs one export; returns its row and, when it succeeded, what Python unpacks from it. */
async function exported(world: World, attemptId: string) {
  const id = await queueExport(world, attemptId);
  await claimExport(world.sql);
  await runExport(id, depsOf(world));
  const row = await exportRow(world, id);
  const files = new Map<string, string>();
  if (row.sha256 !== null) {
    const dir = await Deno.makeTempDir();
    try {
      for (const name of await unzip(objectPath(world.dataDir, row.sha256), dir)) {
        files.set(name.replace(`attempt-${attemptId}/`, ""), await Deno.readTextFile(`${dir}/${name}`));
      }
    } finally {
      await Deno.remove(dir, { recursive: true });
    }
  }
  return { ...row, files };
}

const array = (name: string, dtype: "f64" | "f32" | "u32" | "i32", shape: number[], values: number[]) => ({
  name,
  kind: name.replace(".bsar", ""),
  bytes: writeBsar(name.replace(".bsar", ""), dtype, shape, "1", values),
});

const manifestFile = (summary: Record<string, unknown>) => {
  const manifest = manifestOf("c".repeat(64), [], "succeeded", "accepted");
  Object.assign(manifest.summary, summary);
  return { name: "manifest.json", kind: "manifest", bytes: new TextEncoder().encode(JSON.stringify(manifest)) };
};

Deno.test("every number type of an array is written as it was stored", () =>
  withWorld(async (world) => {
    for (const [dtype, values] of [["f32", [1.5, -2.25]], ["u32", [0, 4294967295]], ["i32", [-2147483648, 7]]] as const) {
      const run = await world.seedResult([
        array("scf_trace.bsar", dtype, [1, 2], [...values]),
        manifestFile({ trace_columns: ["iter", "residual"] }),
      ]);
      const { files } = await exported(world, run.attemptId);
      assert.equal(files.get("scf_trace.csv"), `iter (1),residual (1)\n${values.join(",")}\n`, dtype);
    }
  }));

Deno.test("a table larger than one block of text is written whole", () =>
  withWorld(async (world) => {
    const rows = 60_000;
    const values = Array.from({ length: rows * 2 }, (_, i) => Math.sin(i));
    const run = await world.seedResult([
      array("scf_trace.bsar", "f64", [rows, 2], values),
      manifestFile({ trace_columns: ["iter", "unlisted"] }),
    ]);
    const csv = (await exported(world, run.attemptId)).files.get("scf_trace.csv")!;
    assert.ok(csv.length > 2 << 20, `${csv.length}`);
    assert.equal(csv.split("\n")[0], "iter (1),unlisted"); // a column without a known unit has no brackets
    assert.deepEqual(csv.trimEnd().split("\n").slice(1).join(",").split(",").map(Number), values);
  }));

Deno.test("a run that stored no manifest is exported with what it has", () =>
  withWorld(async (world) => {
    const run = await world.seedResult([array("thermo.bsar", "f64", [1, 2], [1, 2])], { state: "failed" });
    const { state, files } = await exported(world, run.attemptId);
    assert.equal(state, "succeeded");
    assert.equal(files.get("thermo.csv"), "\n1,2\n"); // no manifest, so no column names
    const report = files.get("report.md")!;
    assert.ok(report.startsWith("PARTIAL ") && report.includes("validity invalid"), report);
    assert.ok(!report.includes("- energy_total"), report);
  }));

Deno.test("an attempt that has no verdict yet is reported as invalid, never as whole", () =>
  withWorld(async (world) => {
    const run = await world.seedResult([], { state: "running" });
    await world.sql`update app.attempts set worker_digest = null where id = ${run.attemptId}`; // never started
    const report = (await exported(world, run.attemptId)).files.get("report.md")!;
    assert.ok(report.split("\n")[0].endsWith("validity invalid"), report);
    assert.ok(report.startsWith("PARTIAL "), report);
  }));

Deno.test("the replay names every input, says which are gone, and cites the basis set", () =>
  withWorld(async (world) => {
    const previous = await world.seedResult([manifestFile({})], { edition: "quantum", state: "cancelled" });
    const run = await world.seedResult([manifestFile({})], { edition: "quantum" });
    const purged = crypto.randomUUID();
    await reRecipe(world, run, {
      action: "scf",
      config: '{"basis":{"name":"sto-3g","version":"1","source":"BSE"}}',
      inputs: [{ name: "run", attemptId: purged }],
    });
    // Terminal attempts are immutable, so the resumed run is a second attempt of the same job.
    const [{ id }] = await world.sql<{ id: string }[]>`
      insert into app.attempts (job_id, attempt_no, state, seq, validity, engine_version, worker_digest, resume_of)
      values (${run.jobId}, 2, 'succeeded', 1, 'accepted', '0.1.0', 'd', ${previous.attemptId}) returning id`;
    const { files } = await exported(world, id);
    const replay = files.get("REPLAY.md")!;
    assert.ok(replay.includes("bqchem worker --in /in --out /out"), replay);
    assert.ok(replay.includes("Inputs (copy every file"), replay);
    assert.ok(replay.includes(purged) && replay.includes(previous.attemptId), replay);
    const request = JSON.parse(replay.split("\n").find((l) => l.startsWith('    {"protocol"'))!);
    assert.deepEqual(request.inputs.map((i: { name: string }) => i.name), ["previous"]); // the purged run is left out
    assert.ok(files.get("citations.txt")!.includes("Basis set sto-3g, version 1, source: BSE\n"));
  }));

Deno.test("an export that cannot be built says why and never succeeds", () =>
  withWorld(async (world) => {
    const deleted = await world.seedResult([]);
    await world.sql`update app.projects set deleted_at = clock_timestamp(), purge_at = clock_timestamp() + interval '30 days'
      where id = ${deleted.projectId}`;
    assert.equal((await exported(world, deleted.attemptId)).error_code, "not_found");

    const [{ id: empty }] = await world.sql<{ id: string }[]>`
      insert into app.exports (attempt_ids, idempotency_key, request_sha256)
      values ('{}', ${crypto.randomUUID()}, 'x') returning id`;
    await world.sql`update app.exports set state = 'expired' where id <> ${empty}`;
    await claimExport(world.sql);
    await runExport(empty, depsOf(world));
    assert.equal((await exportRow(world, empty)).error_code, "validation");
  }));

Deno.test("an uploaded original that is damaged or gone fails the export", () =>
  withWorld(async (world) => {
    const original = new TextEncoder().encode("2\nH2\nH 0 0 0\nH 0 0 1\n");
    for (const [damage, code] of [["changed", "integrity"], ["removed", "unavailable"]] as const) {
      const run = await world.seedResult([]);
      const [{ id: structureId }] = await world.sql<{ id: string }[]>`
        insert into app.structure_revisions (project_id, sha256, canonical, atom_count, units, original_sha256)
        values (${run.projectId}, ${sha("{}")}, ${new TextEncoder().encode("{}")}, 2, 'lj_reduced', ${sha(original)}) returning id`;
      const [{ id: recipeId }] = await world.sql<{ id: string }[]>`
        insert into app.recipe_revisions (project_id, structure_id, action, config, config_sha256, estimate, memory_budget_mib)
        select project_id, ${structureId}, action, config, config_sha256, estimate, memory_budget_mib
          from app.recipe_revisions where id = ${run.recipeId} returning id`;
      await world.sql`update app.jobs set recipe_id = ${recipeId} where id = ${run.jobId}`;
      const path = objectPath(world.dataDir, sha(original));
      await Deno.mkdir(`${world.dataDir}/objects/${sha(original).slice(0, 2)}`, { recursive: true });
      if (damage === "changed") await Deno.writeTextFile(path, "other");
      else await Deno.remove(path);
      const row = await exported(world, run.attemptId);
      assert.deepEqual([row.state, row.sha256, row.error_code], ["queued", null, code], damage);
      await world.sql`update app.exports set state = 'expired'`;
    }
    assertEvent(world.lines, "internal_error");
  }));

Deno.test("an export that is not claimed is not run", () =>
  withWorld(async (world) => {
    const id = await queueExport(world, (await world.seedResult([])).attemptId);
    await runExport(id, depsOf(world));
    assert.deepEqual([(await exportRow(world, id)).state, world.lines.length], ["queued", 0]);
  }));
