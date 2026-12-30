// Upgrade and undo (FR-906, H4). Version N+1 is a scratch clone with one more migration.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { api, settle, submit, unwrap } from "../integration/helpers/api.ts";
import { fcc, mdParameters } from "../integration/helpers/examples.ts";
import { stack } from "../integration/helpers/stack.ts";
import { cloneTree, compare, down, events, journey, ops, override, PROJECT, shipped, snapshot, tryShipped, up, type Journey } from "./compose.ts";

test.describe.configure({ mode: "serial" });

const N = "0.1.0";
const NEXT = "0.1.1";
const scratch = mkdtempSync(join(tmpdir(), "bstudio-next-"));
const next = { dir: join(scratch, "src") };
let seeded: Journey;

const schemaVersion = async (): Promise<string> => (await stack("sql", "select max(version) from app.schema_migrations")).trim();

test.beforeAll(async () => {
  test.setTimeout(60 * 60 * 1000);
  await down();
  await up();
  seeded = await journey();
  await cloneTree(next.dir);
  writeFileSync(join(next.dir, "database", "migrations", "0299_dummy.sql"), "create table app.upgrade_dummy (id int primary key);\n");
  const compose = join(next.dir, "compose.yaml");
  writeFileSync(compose, readFileSync(compose, "utf-8").replaceAll(`BSTUDIO_VERSION:-${N}`, `BSTUDIO_VERSION:-${NEXT}`));
  writeFileSync(join(next.dir, "release", "VERSION"), `${NEXT}\n`);
  await shipped(["build"], next);
});

test.afterAll(async () => {
  await down(next);
  await up();
});

test("a full backup volume migrates nothing (F6)", async () => {
  const small = override({
    volumes: { backups: { name: `${PROJECT}_backups_small`, driver_opts: { type: "tmpfs", device: "tmpfs", o: "size=1m,uid=1000,gid=1000" } } },
  });
  await down({}, false);
  const o = { ...next, overrides: [small] };
  const failed = await tryShipped(["up", "-d", "--wait"], o);
  expect(failed.code).not.toBe(0);
  expect((await events("preflight", "backup_failed", o))[0]).toMatchObject({ code: "low_space" });
  expect((await events("preflight", "preflight_failed", o))[0]).toMatchObject({ reason: "backup_failed" });
  expect(await schemaVersion()).not.toBe("299");
  await down(o, false);
  await tryShipped(["rm", "-f"], o);
  await up();
});

test("T-S16 upgrade then undo", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bstudio-upgrade-"));
  await shipped(["stop", "engine", "app"]);
  await snapshot(join(dir, "before.json"));
  await up(next);
  const [done] = (await events("preflight", "backup_done", next)).filter((e) => e.kind === "pre_upgrade");
  const [applied] = (await events("app", "migration_applied", next)).filter((e) => e.version === "299");
  expect(done).toBeDefined();
  expect(Date.parse(String(done.ts))).toBeLessThanOrEqual(Date.parse(String(applied.ts)));
  expect(await schemaVersion()).toBe("299");
  expect((await unwrap(api().getAttempt(seeded.materials.md))).state).toBe("succeeded");
  const name = (await ops(["list"], next)).stdout.split("\n").filter((n) => n.endsWith("-pre_upgrade")).at(-1)!;

  // The old version refuses the new database and names the way back.
  await down(next, false);
  const refused = await tryShipped(["up", "-d", "--wait"]);
  expect(refused.code).not.toBe(0);
  expect((await events("preflight", "preflight_failed"))[0]).toMatchObject({ reason: "schema_newer", observed: 299 });
  expect((await shipped(["logs", "preflight"]))).toContain(`docker compose run --rm ops restore ${name}`);

  await down({}, false);
  const restored = await ops(["restore", name]);
  expect(restored.code, restored.stderr).toBe(0);
  await snapshot(join(dir, "after.json"));
  const equal = await compare(join(dir, "before.json"), join(dir, "after.json"));
  expect(equal.code, equal.stdout).toBe(0);
  await up();
});

test("a run that is live during an upgrade ends interrupted and can be retried", async () => {
  test.setTimeout(45 * 60 * 1000);
  const structure = await unwrap(api().createStructure(seeded.materials.projectId, { source: "inline", structure: fcc(4), parentId: null }));
  const { attempt } = await submit(seeded.materials.projectId, {
    structureId: structure.id, action: "md", seed: 7, parameters: mdParameters(100_000), inputs: [],
  });
  await expect.poll(async () => (await unwrap(api().getAttempt(attempt.id))).state, { timeout: 120_000 }).toBe("running");
  await up(next);
  const ended = await settle(attempt.id, 120_000);
  expect(ended.state).toBe("interrupted");
  const retry = await unwrap(api().retryAttempt(attempt.id, { idempotencyKey: `retry-${attempt.id}` }));
  expect((await settle(retry.attempt.id, 30 * 60 * 1000)).state).toBe("succeeded");
});
