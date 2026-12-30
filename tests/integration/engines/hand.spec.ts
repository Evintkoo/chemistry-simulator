// E09, E10: the two hand tools plans 07 and 08 build on.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { api, newProject, unwrap } from "../helpers/api.ts";
import { fcc, h2, mdParameters, scfParameters } from "../helpers/examples.ts";
import { engineExec, ROOT, setReferences } from "../helpers/stack.ts";
import { addStructure, arch, hashlib, refusal, scratch } from "./support.ts";

test("E09 engineExec", async () => {
  const dir = scratch();
  writeFileSync(join(dir, "a"), "alpha ");
  mkdirSync(join(dir, "d"));
  writeFileSync(join(dir, "d", "b.bin"), "beta");
  const done = await engineExec(["sh", "-c", "cat - a.txt d/b.bin > out/c; pwd; echo done; exit 3"], {
    stdin: "in ",
    put: { "a.txt": join(dir, "a"), d: join(dir, "d") },
    get: { "out/c": join(dir, "c") },
  });
  expect(done.code).toBe(3);
  const [made, word] = done.stdout.trim().split("\n");
  expect(word).toBe("done");
  expect(readFileSync(join(dir, "c"), "utf-8")).toBe("in alpha beta");
  expect((await engineExec(["test", "-e", made])).code).not.toBe(0);

  // The contract fixture's 4-atom box is too small for its cutoff (rule M4), so the config is built here.
  const fixture = { schema_version: "1.0", edition: "materials", action: "md", units: "lj_reduced", seed: 1, structure: fcc(4), ...mdParameters(1000) };
  writeFileSync(join(dir, "good.json"), JSON.stringify(fixture));
  writeFileSync(join(dir, "bad.json"), JSON.stringify({ ...fixture, surprise: 1 }));
  const validate = (name: string) => engineExec(["bmat", "validate", "--config", "c.json"], { put: { "c.json": join(dir, name) } });
  expect((await validate("good.json")).code).toBe(0);
  expect((await validate("bad.json")).code).not.toBe(0);
});

test("E10 references load, block only their engine, and clear @dev-stack", async () => {
  const { editions } = await unwrap(api().capabilities());
  const digest = editions.find((e) => e.edition === "materials")!.workerDigest;
  expect(digest).toBe(`sha256:${hashlib(`${ROOT}/dist/bin/linux-${await arch()}/bmat`)}`);
  const materials = await newProject("materials");
  const quantum = await newProject("quantum");
  const md = { structureId: await addStructure(materials.id, fcc(4)), action: "md" as const, seed: 1, parameters: mdParameters(1000), inputs: [] };
  const scf = { structureId: await addStructure(quantum.id, h2()), action: "scf" as const, seed: 1, parameters: scfParameters(), inputs: [] };
  const row = { gate: "M-G05", datasetVersion: "e10", measured: 1, tolerance: 0.5, status: "fail", inputSha256: "0".repeat(64), engineDigest: digest, citation: "E10" };
  const file = join(scratch(), "references.json");
  const rows = async () => (await unwrap(api().capabilities())).references;
  try {
    writeFileSync(file, JSON.stringify([row]));
    await setReferences(file);
    expect(await rows()).toEqual([row]);
    expect((await refusal(api().createRecipe(materials.id, md))).status).toBe(422);
    await unwrap(api().createRecipe(quantum.id, scf));

    writeFileSync(file, JSON.stringify([{ ...row, engineDigest: `sha256:${"1".repeat(64)}` }]));
    await setReferences(file);
    expect((await rows()).map((r) => r.status)).toEqual(["not_run"]);
    await unwrap(api().createRecipe(materials.id, md));

    writeFileSync(file, JSON.stringify({ rows: [] }));
    await expect(setReferences(file)).rejects.toThrow("exited 1");
    expect((await rows()).map((r) => r.status)).toEqual(["not_run"]);

    await setReferences(null);
    expect(await rows()).toEqual([]);
    await unwrap(api().createRecipe(materials.id, md));
  } finally {
    await setReferences(null);
  }
});
