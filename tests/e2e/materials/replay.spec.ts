// M-S08: an exported run can be replayed byte for byte and repeated. No product code is under test but the export.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { api, unwrap } from "../../integration/helpers/api.ts";
import { openRun } from "../../integration/helpers/page.ts";
import { engineExec } from "../../integration/helpers/stack.ts";
import { apiRun, downloaded, NVE, seed, summaryOf } from "./runs.ts";
import { raw } from "./world.ts";

// Unpacks the ZIP and checks every listed digest with the standard library only.
const UNPACK = `
import hashlib, sys, zipfile, pathlib
archive, out = sys.argv[1], pathlib.Path(sys.argv[2])
with zipfile.ZipFile(archive) as z:
    z.extractall(out)
    names = set(z.namelist())
listed = {}
for line in (out / "checksums.sha256").read_text().splitlines():
    digest, name = line.split("  ", 1)
    listed[name] = digest
    if hashlib.sha256((out / name).read_bytes()).hexdigest() != digest:
        sys.exit("digest differs: " + name)
if names - set(listed) != {"checksums.sha256"}:
    sys.exit("unlisted files: " + repr(names - set(listed)))
`;

const sha = (data: Buffer) => createHash("sha256").update(data).digest("hex");

/** Runs the REPLAY.md request against a copy of the exported config; returns the events and the output folder. */
async function replay(request: string, config: Buffer) {
  const work = mkdtempSync(join(tmpdir(), "replay-"));
  const input = join(work, "in");
  mkdirSync(input);
  writeFileSync(join(input, "config.json"), config);
  const out = join(work, "out");
  const done = await engineExec(["bmat", "worker", "--in", "in", "--out", "out"], { stdin: `${request}\n`, put: { in: input }, get: { out } });
  return { ...done, out };
}

test("T-M-S08 the export replays to the same bytes and the recipe repeats", async ({ page }) => {
  const s = await seed();
  const aid = await apiRun(s, "md", NVE);
  await openRun(page, "materials", aid);
  await page.getByRole("button", { name: "Export" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Start export" }).click();
  const link = dialog.getByRole("link", { name: "Download ZIP" });
  await expect(link).toBeVisible({ timeout: 120_000 });
  const shownDigest = await dialog.locator("code").textContent();
  const zip = await downloaded(page, link);
  expect(sha(zip.bytes)).toBe(shownDigest);

  const dir = mkdtempSync(join(tmpdir(), "export-"));
  execFileSync("python3", ["-I", "-c", UNPACK, zip.path, dir]);
  const run = join(dir, `attempt-${aid}`);
  const instructions = readFileSync(join(dir, "REPLAY.md"), "utf8");
  const request = instructions.split("\n").find((line) => line.startsWith('    {"protocol"'))!.trim();
  expect(instructions).toContain("bmat worker --in /in --out /out");

  const capabilities = await unwrap(api().capabilities());
  const digest = capabilities.editions.find((e) => e.edition === "materials")!.workerDigest;
  const binary = await engineExec(["sha256sum", "/opt/workers/bmat"]);
  expect(digest).toContain(binary.stdout.split(" ")[0]!);
  expect(instructions).toContain(`Worker digest: ${digest}`);

  const config = readFileSync(join(run, "config.json"));
  const replayed = await replay(request, config);
  expect(replayed.code).toBe(0);
  for (const name of ["thermo.bsar", "positions.bsar"]) {
    expect(sha(readFileSync(join(replayed.out, name))), name).toBe(sha(readFileSync(join(run, name))));
  }

  const again = await apiRun(s, "md", NVE);
  const [first, second] = [await raw.manifest(aid), await raw.manifest(again)];
  expect(second.config_sha256).toBe(first.config_sha256);
  expect(second.engine.version).toBe(first.engine.version);
  expect(second.seed).toBe(first.seed);
  const repeated = await summaryOf(again);
  for (const [name, entry] of Object.entries(await summaryOf(aid))) {
    if (name.endsWith("_columns")) continue;
    expect(Math.abs(repeated[name]!.value - entry.value), name).toBeLessThanOrEqual(1e-10);
  }
  const finer = await apiRun(s, "md", { ...NVE, sampler: { kind: "nve", dt: 0.001, steps: 10000 } });
  expect((await raw.manifest(finer)).config_sha256).not.toBe(first.config_sha256);

  // The proof that this check can fail: one changed byte of the config is refused.
  const changed = Buffer.from(config);
  changed[changed.length - 1] = changed[changed.length - 1]! ^ 1;
  const refused = await replay(request, changed);
  expect(refused.stdout).toContain("config_digest_mismatch");
});
