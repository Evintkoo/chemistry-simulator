// Q-S07 and Q-S08: an export can be checked and run again with the same worker binary.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { api, settle, submit } from "../../integration/helpers/api.ts";
import { engineExec } from "../../integration/helpers/stack.ts";
import { example, raw, scfParameters, DEFAULT_RAW, sha256 } from "./support/helpers.ts";
import { exportRun } from "./support/export.ts";
import { pyscfEnergies } from "./support/pyscf.ts";

const ARRAYS = ["density.bsar", "scf_trace.bsar", "orbital_energies.bsar"];
const UNZIP = `
import hashlib, sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
listed = dict(reversed(line.split("  ", 1)) for line in z.read("checksums.sha256").decode().splitlines())
assert sorted(listed) == sorted(n for n in z.namelist() if n != "checksums.sha256")
for name, digest in listed.items():
    assert hashlib.sha256(z.read(name)).hexdigest() == digest, name
z.extractall(sys.argv[2])
`;

/** Runs the worker on one request line, with `config` as in/config.json. */
async function worker(request: string, config: Buffer, out: string): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "replay-"));
  try {
    mkdirSync(join(dir, "in"));
    writeFileSync(join(dir, "in", "config.json"), config);
    const run = await engineExec(["bqchem", "worker", "--in", "in", "--out", "out"], {
      stdin: `${request}\n`, put: { in: join(dir, "in") },
      get: Object.fromEntries([...ARRAYS, "manifest.json"].map((name) => [`out/${name}`, join(out, name)])),
    });
    expect(run.code, run.stdout).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("T-Q-S07 T-Q-S08 replay", async ({ page }) => {
  await page.goto("/quantum/reference");
  await page.getByRole("button", { name: "Start tutorial" }).click();
  await page.getByRole("button", { name: "Run live" }).click();
  await expect(page).toHaveURL(/\/quantum\/runs\/[0-9a-f-]{36}/);
  const attemptId = new URL(page.url()).pathname.split("/").at(-1)!;
  const attempt = await settle(attemptId, 600_000);
  expect(attempt.state).toBe("succeeded");
  const summary = await raw.summary(attemptId);

  const zip = await exportRun(page);
  expect(sha256(zip.bytes)).toBe(zip.sha256);
  const dir = mkdtempSync(join(tmpdir(), "export-"));
  try {
    execFileSync("python3", ["-I", "-c", UNZIP, zip.path, join(dir, "files")]);
    const exported = (name: string) => readFileSync(join(dir, "files", `attempt-${attemptId}`, name));
    const replay = readFileSync(join(dir, "files", "REPLAY.md"), "utf8");

    const digest = (await engineExec(["sha256sum", "/opt/workers/bqchem"])).stdout.split(" ")[0]!;
    expect(replay).toContain(digest);
    const request = /^ {4}(\{"protocol".*\})$/m.exec(replay)![1]!;
    const out = join(dir, "out");
    mkdirSync(out);
    await worker(request, exported("config.json"), out);
    for (const name of ARRAYS) expect(readFileSync(join(out, name)).equals(exported(name)), name).toBe(true);
    const again = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
    expect(again.summary.e_total.value).toBe(summary.e_total.value);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const listed = async (id: string) => {
    const reply = await api().listArtifacts(id);
    if (!reply.ok) throw new Error(reply.error.message);
    return reply.value.manifest!;
  };
  const config = await raw.config(attemptId);
  const structures = await api().getProject(attempt.projectId);
  if (!structures.ok) throw new Error(structures.error.message);
  const structureId = structures.value.structures.at(-1)!.id;
  const rerun = async (energyTol: string) => {
    const parameters = scfParameters({
      ...DEFAULT_RAW, energyTol, memoryMib: String(config.execution.memory_budget_mib),
    });
    const job = await submit(attempt.projectId, { structureId, action: "scf", seed: config.seed, inputs: [], parameters });
    await settle(job.attempt.id, 600_000);
    return listed(job.attempt.id);
  };
  const first = await listed(attemptId);
  const same = await rerun("1e-10");
  expect(same.config_sha256).toBe(first.config_sha256);
  expect(Math.abs((same.summary.e_total as { value: number }).value - summary.e_total.value)).toBeLessThanOrEqual(1e-10);
  expect((await rerun("1e-9")).config_sha256).not.toBe(first.config_sha256);
  await test.info().attach("observed", { body: JSON.stringify({ exportSha256: zip.sha256, eTotal: summary.e_total.value }) });
});

test("the committed H2 sample gives its expected energy and is what the reference page offers", async ({ page, request }) => {
  const config = example("h2-starter.config.json");
  const expected = JSON.parse(example("h2-starter.expected.json")) as { e_total: number; units: string };
  const dir = mkdtempSync(join(tmpdir(), "sample-"));
  try {
    writeFileSync(join(dir, "config.json"), config);
    const run = await engineExec(["bqchem", "energy", "--config", "config.json", "--out", "run"], {
      put: { "config.json": join(dir, "config.json") }, get: { "run/manifest.json": join(dir, "manifest.json") },
    });
    expect(run.code, run.stdout).toBe(0);
    const e = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")).summary.e_total;
    expect(e.units).toBe(expected.units);
    expect(Math.abs(e.value - expected.e_total)).toBeLessThanOrEqual(1e-10);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const atoms = JSON.parse(config).structure.atoms;
  const [reference] = await pyscfEnergies([{ name: "h2-starter", basis: "sto-3g", charge: 0, atoms }]);
  expect(Math.abs(reference!.e_total - expected.e_total)).toBeLessThanOrEqual(1e-7);

  await page.goto("/quantum/reference");
  const href = await page.getByRole("link", { name: "H2 sample config" }).getAttribute("href");
  expect(await (await request.get(href!)).text()).toBe(config);
});
