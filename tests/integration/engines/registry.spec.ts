// E01: both real workers register, and the API reports what runs.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { api, unwrap } from "../helpers/api.ts";
import { engineExec, ROOT, stack } from "../helpers/stack.ts";
import { arch, hashlib, python, scratch } from "./support.ts";

test("E01 both editions register with the digest of the running binary", async () => {
  const published = JSON.parse((await engineExec(["cat", "/data/engines.json"])).stdout) as { engines: { edition: string; digest: string }[] };
  const { editions } = await unwrap(api().capabilities());
  expect(editions.map((e) => e.edition).sort()).toEqual(["materials", "quantum"]);
  const target = `${ROOT}/dist/bin/linux-${await arch()}`;
  for (const [edition, binary] of [["materials", "bmat"], ["quantum", "bqchem"]] as const) {
    const served = editions.find((e) => e.edition === edition)!;
    const digest = `sha256:${hashlib(`${target}/${binary}`)}`;
    expect(served.workerDigest).toBe(digest);
    expect(published.engines.find((e) => e.edition === edition)?.digest).toBe(digest);
  }
  const materials = editions.find((e) => e.edition === "materials")!;
  const quantum = editions.find((e) => e.edition === "quantum")!;
  expect([...materials.actions].sort()).toEqual(["analyze", "mc", "md", "relax"]);
  expect([...quantum.actions].sort()).toEqual(["field", "scf"]);
  expect(materials.features).toContain("resume");
  expect(materials.basisSets).toEqual([]);
  expect(quantum.basisSets.map((b) => b.name).sort()).toEqual(["6-31g", "sto-3g"]);
  for (const served of quantum.basisSets) {
    const done = await engineExec(["bqchem", "basis", "--name", served.name, "--elements", "1,2,3,4,5,6,7,8,9,10"]);
    expect(done.code).toBe(0);
    const same = python("import json,sys,rfc8785;a,b=json.load(sys.stdin);print(rfc8785.dumps(a)==rfc8785.dumps(b))", [],
      JSON.stringify([JSON.parse(done.stdout), served]));
    expect(same, served.name).toBe("True");
  }
});

test("F3 a workers entry that fails leaves the engine down @dev-stack", async () => {
  const workers = join(scratch(), "workers.json");
  writeFileSync(workers, JSON.stringify([{ edition: "materials", path: "/bin/false" }]));
  try {
    await expect(stack("up", "--workers", workers, "--ready-timeout-s", "30")).rejects.toThrow("not ready after 30 s");
    const health = await unwrap(api().healthReady());
    expect(health.checks.engine).toBe(false);
  } finally {
    await stack("up");
  }
});
