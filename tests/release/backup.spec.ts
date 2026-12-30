// Backup and restore on the shipped stack (FR-907). The refusal tables that need no stack are in
// tests/release/unit, which runs inside the ops image.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { api, newProject, settle, submit, unwrap } from "../integration/helpers/api.ts";
import { h2, scfParameters } from "../integration/helpers/examples.ts";
import { stack } from "../integration/helpers/stack.ts";
import { compare, docker, down, journey, ops, override, PROJECT, shipped, snapshot, SPEC_DIR, up, type Journey, type Options } from "./compose.ts";

test.describe.configure({ mode: "serial" });

const PAUSED = `${PROJECT}-paused`;
const HOLDER = `${PROJECT}-holder`;
const T_RESTORE_MS = 10 * 60 * 1000;
const tmp = (): string => mkdtempSync(join(tmpdir(), "bstudio-backup-"));
let seeded: Journey;

test.beforeAll(async () => {
  seeded = await journey();
});
test.afterAll(async () => {
  await docker("rm", "-f", PAUSED, HOLDER);
  await down();
  await up();
});

const stopApp = () => shipped(["stop", "engine", "app"]);
const startApp = () => up();

async function backup(o: Options = {}): Promise<string> {
  const done = await ops(["backup"], o);
  expect(done.code, done.stderr).toBe(0);
  return done.stdout.trim().split("\n").at(-1)!;
}
const list = async (o: Options = {}): Promise<string[]> => (await ops(["list"], o)).stdout.split("\n").filter(Boolean);
async function restore(name: string, o: Options = {}): Promise<{ code: number; stdout: string; stderr: string }> {
  return ops(["restore", name], o);
}
/** Python inside a one-off ops container, with the volumes read-write. */
const python = (code: string, o: Options = {}) => shipped(["run", "--rm", "-T", "--entrypoint", "python3", "ops", "-c", code], o);
const projects = async (): Promise<string[]> =>
  (await unwrap(api().listProjects({ edition: "materials" }))).items.map((p) => p.name).sort();

/** A backup held at `step` in a detached container; `go` lets it finish and returns its name. */
async function pausedBackup(step: string): Promise<{ go(): Promise<string> }> {
  await docker("rm", "-f", PAUSED);
  await shipped(["run", "-d", "--name", PAUSED, "--entrypoint", "python3", "-v", `${SPEC_DIR}/backup_paused.py:/test/backup_paused.py:ro`,
    "ops", "/test/backup_paused.py", step]);
  await expect.poll(async () => (await docker("logs", PAUSED)).stdout, { timeout: 60_000 }).toContain(`paused ${step}`);
  return {
    async go() {
      expect((await docker("exec", PAUSED, "touch", "/backups/go")).code).toBe(0);
      expect((await docker("wait", PAUSED)).stdout.trim()).toBe("0");
      const name = (await docker("logs", PAUSED)).stdout.trim().split("\n").at(-1)!;
      await docker("rm", PAUSED);
      return name;
    },
  };
}

test("test_round_trip_equal", async () => {
  const dir = tmp();
  await stopApp();
  await snapshot(join(dir, "before.json"));
  const name = await backup();
  await startApp();
  // The two documented copy commands.
  await shipped(["cp", `app:/backups/${name}`, join(dir, name)]);
  await down();
  await up();
  await stopApp();
  await shipped(["--profile", "ops", "create", "ops"]);
  await shipped(["--profile", "ops", "cp", join(dir, name), `ops:/backups/${name}`]);
  const done = await restore(name);
  expect(done.code, done.stderr).toBe(0);
  const event = done.stdout.split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l)).find((e) => e.event === "restore_verified");
  expect(event).toMatchObject({ level: "info", service: "ops", mismatches: 0 });
  expect(event.rows_checked).toBeGreaterThan(0);
  expect(event.files_checked).toBe(event.rows_checked);
  await snapshot(join(dir, "after.json"));
  const equal = await compare(join(dir, "before.json"), join(dir, "after.json"));
  expect(equal.code, equal.stdout).toBe(0);
  // F12: one changed value is seen.
  await stack("sql", "update app.projects set name = name || ' x'");
  await snapshot(join(dir, "changed.json"));
  expect((await compare(join(dir, "before.json"), join(dir, "changed.json"))).code).toBe(1);
  await startApp();
});

test("test_backup_during_commits", async () => {
  const paused = await pausedBackup("listed");
  const { id } = await newProject("quantum", "committed during a backup");
  const structure = await unwrap(api().createStructure(id, { source: "inline", structure: h2(), parentId: null }));
  const { attempt } = await submit(id, { structureId: structure.id, action: "scf", seed: 1, parameters: scfParameters(), inputs: [] });
  expect((await settle(attempt.id, 120_000)).state).toBe("succeeded");
  const name = await paused.go();
  const dir = tmp();
  await shipped(["cp", `app:/backups/${name}/manifest.json`, join(dir, "manifest.json")]);
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf-8")) as { files: { sha256: string }[] };
  await stopApp();
  expect((await restore(name)).code).toBe(0);
  const referenced = await stack("sql", `select sha256 from app.artifacts union select original_sha256 from app.structure_revisions
    where original_sha256 is not null union select sha256 from app.exports where state = 'succeeded'`);
  expect(manifest.files.map((f) => f.sha256).sort()).toEqual(referenced.trim().split("\n").sort());
  expect((await stack("sql", `select count(*) from app.attempts where id = '${attempt.id}'`)).trim()).toBe("0");
  await startApp();
});

test("test_backup_during_sweep", async () => {
  const orphan = `/data/objects/ff/${"f".repeat(64)}`;
  await python(`import os; os.makedirs("/data/objects/ff", exist_ok=True); open("${orphan}", "w").write("orphan")`);
  const exists = async () => (await python(`import os; print(os.path.exists("${orphan}"))`)).trim();
  const paused = await pausedBackup("copying");
  const since = new Date().toISOString();
  await shipped(["restart", "engine"]); // the sweep runs at start
  await expect.poll(async () => shipped(["logs", "--since", since, "engine"]), { timeout: 120_000 }).toContain("scheduler_started");
  await new Promise((done) => setTimeout(done, 3000));
  expect(await exists()).toBe("True");
  await paused.go();
  await shipped(["restart", "engine"]); // control: with the store free the same file goes
  await expect.poll(exists, { timeout: 120_000 }).toBe("False");
  await startApp();
});

test("test_pre_restore_returns_data", async () => {
  const name = await backup();
  const before = await projects();
  await unwrap(api().deleteProject(seeded.materials.projectId));
  await newProject("materials", "added after the backup");
  const after = await projects();
  await stopApp();
  expect((await restore(name)).code).toBe(0);
  await startApp();
  expect(await projects()).toEqual(before);
  const saved = (await list()).filter((n) => n.endsWith("-pre_restore")).at(-1)!;
  await stopApp();
  expect((await restore(saved)).code).toBe(0);
  await startApp();
  expect(await projects()).toEqual(after);
});

test("test_restore_refused_while_app_up", async () => {
  const name = await backup();
  const before = await projects();
  const refused = await restore(name);
  expect(refused.code).toBe(1);
  expect(refused.stderr).toContain("the database is in use");
  expect(await projects()).toEqual(before);
});

test("test_ops_list_verify_delete and a flipped byte", async () => {
  const [first, second] = [await backup(), await backup()];
  const sha = (await python(`import json; print(json.load(open("/backups/${second}/manifest.json"))["files"][0]["sha256"])`)).trim();
  await python(`p = "/backups/${second}/objects/${sha.slice(0, 2)}/${sha}"; d = bytearray(open(p, "rb").read()); d[0] ^= 1; open(p, "wb").write(d)`);
  expect((await ops(["verify", first])).code).toBe(0);
  const bad = await ops(["verify", second]);
  expect(bad.code).toBe(1);
  expect(bad.stderr).toContain(sha);
  await stopApp();
  const dir = tmp();
  await snapshot(join(dir, "before.json"));
  const refused = await restore(second); // F5
  expect(refused.code).toBe(1);
  expect(refused.stderr).toContain(sha);
  await snapshot(join(dir, "after.json"));
  expect((await compare(join(dir, "before.json"), join(dir, "after.json"))).code).toBe(0);
  await startApp();
  const traversal = await ops(["delete", "../data"]);
  expect(traversal.code).toBe(1);
  expect(traversal.stderr).toContain("not a backup name");
  const names = await list();
  expect((await ops(["delete", second])).code).toBe(0);
  expect(await list()).toEqual(names.filter((n) => n !== second));
});

test("test_full_backup_volume_aborts_restore", async () => {
  const name = await backup();
  const dir = tmp();
  await shipped(["cp", `app:/backups/${name}`, join(dir, name)]);
  const small = override({
    volumes: { backups: { name: `${PROJECT}_backups_small`, driver_opts: { type: "tmpfs", device: "tmpfs", o: "size=256m,uid=1000,gid=1000" } } },
  });
  await stopApp();
  const o = { overrides: [small] };
  try {
    // A tmpfs volume lives as long as some container uses it.
    await shipped(["run", "-d", "--name", HOLDER, "--entrypoint", "sleep", "ops", "600"], o);
    expect((await docker("cp", join(dir, name), `${HOLDER}:/backups/${name}`)).code).toBe(0);
    await snapshot(join(dir, "before.json"));
    const refused = await restore(name, o);
    expect(refused.code).toBe(1);
    expect(refused.stdout).toContain('"code":"low_space"');
    await snapshot(join(dir, "after.json"));
    expect((await compare(join(dir, "before.json"), join(dir, "after.json"))).code).toBe(0);
    expect(await list(o)).toEqual([name]);
  } finally {
    await docker("rm", "-f", HOLDER);
    await docker("volume", "rm", `${PROJECT}_backups_small`);
    await startApp();
  }
});

test("test_unflagged_mismatch_fails and test_flagged_corrupt_still_backs_up", async () => {
  const sha = (await stack("sql", "select sha256 from app.artifacts order by sha256 limit 1")).trim();
  await stack("corrupt", sha);
  const before = await list();
  const failed = await ops(["backup"]);
  expect(failed.code).toBe(1);
  expect(failed.stdout).toContain('"code":"digest_mismatch"');
  expect(await list()).toEqual(before);
  await stack("sql", `update app.artifacts set corrupt_at = clock_timestamp() where sha256 = '${sha}'`);
  const name = await backup();
  expect(await python(`import json; print(json.load(open("/backups/${name}/manifest.json"))["corrupt"])`)).toContain(sha);
  await stack("corrupt", sha); // flips the same byte back
  await stack("sql", `update app.artifacts set corrupt_at = null where sha256 = '${sha}'`);
});

test("test_partial_directory_never_listed", async () => {
  const before = await list();
  await pausedBackup("copying");
  expect((await docker("kill", PAUSED)).code).toBe(0);
  await docker("rm", PAUSED);
  expect(await list()).toEqual(before);
  expect(await python('import glob; print(len(glob.glob("/backups/*.partial")))')).not.toBe("0\n");
});

test("test_restore_2gib_under_t_restore", async () => {
  test.setTimeout(45 * 60 * 1000);
  await down();
  await up();
  await journey();
  const attempt = (await stack("sql", "select id from app.attempts where state = 'succeeded' limit 1")).trim();
  const sha = (await python(`
import hashlib, os
h = hashlib.sha256()
os.makedirs("/data/tmp", exist_ok=True)
with open("/data/tmp/big", "wb") as f:
    for _ in range(2048):
        block = os.urandom(1 << 20)
        h.update(block)
        f.write(block)
d = "/data/objects/" + h.hexdigest()[:2]
os.makedirs(d, exist_ok=True)
os.rename("/data/tmp/big", d + "/" + h.hexdigest())
os.chmod(d + "/" + h.hexdigest(), 0o640)
print(h.hexdigest())
`)).trim();
  await stack("sql", `insert into app.artifacts (attempt_id, name, kind, sha256, bytes, block_sha256, validity)
    values ('${attempt}', 'big.bin', 'test', '${sha}', ${2 * 1024 ** 3}, '{}', 'accepted')`);
  const name = await backup();
  await stopApp();
  const started = Date.now();
  const done = await restore(name);
  const elapsed = Date.now() - started;
  expect(done.code, done.stderr).toBe(0);
  expect(done.stdout).toContain('"mismatches":0');
  expect(elapsed).toBeLessThanOrEqual(T_RESTORE_MS);
  writeFileSync(test.info().outputPath("restore-2gib.json"), JSON.stringify({ elapsed_ms: elapsed }));
});
