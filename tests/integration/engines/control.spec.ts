// E05, E08: cancel and resume are exact, and the CLI reproduces a platform run.
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { ResultManifest } from "@bstudio/contracts";
import { api, newProject, settle, submit, unwrap } from "../helpers/api.ts";
import { fcc, h2, mdParameters, scfParameters } from "../helpers/examples.ts";
import { engineExec, stack } from "../helpers/stack.ts";
import { hydrogens } from "./hydrogens.ts";
import { addStructure, configBytes, files, hashlib, run, scratch } from "./support.ts";

const metricSteps = async (attemptId: string): Promise<number[]> =>
  (await stack("sql", `select body->>'step' from app.events where attempt_id = '${attemptId}' and kind = 'metrics' order by seq`))
    .split("\n").filter((l) => l !== "").map(Number);

async function until(check: () => Promise<boolean>, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`condition not met after ${timeoutMs} ms`);
    await new Promise((done) => setTimeout(done, 100));
  }
}

/** 202 within 1 s and `cancelled` within 5 s (T_CANCEL). */
async function cancelInTime(attemptId: string): Promise<void> {
  const asked = Date.now();
  await unwrap(api().cancelAttempt(attemptId));
  expect(Date.now() - asked).toBeLessThanOrEqual(1000);
  expect((await settle(attemptId, 5000)).state).toBe("cancelled");
}

test("E05 T-M-S04 a cancelled md run resumes to the bytes of an uninterrupted one", async () => {
  const projectId = (await newProject("materials", "E05")).id;
  const structureId = await addStructure(projectId, fcc(4));
  const input = { structureId, action: "md" as const, seed: 11, parameters: mdParameters(20_000), inputs: [] };
  const { attempt } = await submit(projectId, input);
  await until(async () => (await metricSteps(attempt.id)).length >= 3, 120_000);
  await cancelInTime(attempt.id);
  const cancelled = await files(attempt.id);
  expect(cancelled.names).toContain("checkpoint.bin");

  const resumed = await unwrap(api().resumeAttempt(attempt.id, { idempotencyKey: randomUUID() }));
  expect(resumed.attempt.resumeOf).toBe(attempt.id);
  expect((await settle(resumed.attempt.id, 300_000)).state).toBe("succeeded");
  expect((await metricSteps(resumed.attempt.id))[0]).toBeGreaterThan((await metricSteps(attempt.id)).at(-1)!);
  const whole = await files(await run(projectId, input));
  const joined = await files(resumed.attempt.id);
  const previous = joined.manifest.inputs.find((i) => i.name === "previous");
  expect(previous?.sha256).toBe(hashlib(join(cancelled.dir, "manifest.json")));
  for (const name of ["thermo.bsar", "positions.bsar", "images.bsar", "steps.bsar", "velocities_final.bsar"]) {
    expect(readFileSync(join(joined.dir, name)).equals(readFileSync(join(whole.dir, name))), name).toBe(true);
  }
});

test("E05 a running direct scf of 64 AOs cancels in time", async () => {
  const projectId = (await newProject("quantum", "E05")).id;
  const structureId = await addStructure(projectId, hydrogens());
  const parameters = { ...scfParameters(), integrals: { provider: "direct", screening_threshold: 0 } };
  const { attempt } = await submit(projectId, { structureId, action: "scf", seed: 1, parameters, inputs: [] });
  await until(async () => (await unwrap(api().getAttempt(attempt.id))).state === "running", 60_000);
  await cancelInTime(attempt.id);
});

/** Every result file by digest. diagnostics.jsonl is a log that carries clock readings (plan 03), so its lines are compared. */
const digests = (manifest: ResultManifest) =>
  manifest.artifacts.filter((a) => a.path !== "diagnostics.jsonl").map((a) => [a.path, a.sha256]).sort();

const diagnostics = (dir: string): unknown[] =>
  readFileSync(join(dir, "diagnostics.jsonl"), "utf-8").trim().split("\n").map((line) => {
    const { ts: _ts, wall_ms: _wall, ...rest } = JSON.parse(line) as Record<string, unknown>;
    return rest;
  });

async function replay(binary: "bmat" | "bqchem", verb: "run" | "energy", attemptId: string): Promise<void> {
  const dir = scratch();
  writeFileSync(join(dir, "config.json"), await configBytes(attemptId));
  const done = await engineExec([binary, verb, "--config", "config.json", "--out", "out"], {
    put: { "config.json": join(dir, "config.json") },
    get: { out: join(dir, "out") },
  });
  expect(done.code).toBe(0);
  const byHand = JSON.parse(readFileSync(join(dir, "out", "manifest.json"), "utf-8")) as ResultManifest;
  const stored = await files(attemptId);
  expect(digests(stored.manifest).length).toBeGreaterThan(0);
  expect(digests(byHand)).toEqual(digests(stored.manifest));
  expect(diagnostics(join(dir, "out")).length).toBeGreaterThan(0);
  expect(diagnostics(join(dir, "out"))).toEqual(diagnostics(stored.dir));
}

test("E08 the CLI reproduces md and scf", async () => {
  const materials = (await newProject("materials", "E08")).id;
  const md = await run(materials, { structureId: await addStructure(materials, fcc(4)), action: "md", seed: 3, parameters: mdParameters(2000), inputs: [] });
  await replay("bmat", "run", md);
  const quantum = (await newProject("quantum", "E08")).id;
  const scf = await run(quantum, { structureId: await addStructure(quantum, h2()), action: "scf", seed: 1, parameters: scfParameters(), inputs: [] });
  await replay("bqchem", "energy", scf);
});
