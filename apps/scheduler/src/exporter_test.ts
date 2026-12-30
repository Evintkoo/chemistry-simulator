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
