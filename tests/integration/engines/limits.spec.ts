// E06, E07: the estimates and the address-space limit fit the real engines.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { MaterialsStructure, RecipeInput } from "@bstudio/contracts";
import { buildLattice } from "@bstudio/domain-core/structure";
import { api, newProject, settle, submit, unwrap } from "../helpers/api.ts";
import { fcc, h2, materialsParameters, mdParameters, scfParameters, fieldParameters } from "../helpers/examples.ts";
import { estimateViolations, minimalPassing, type EstimateRow } from "../helpers/judge.ts";
import { engineExec, planNumber, ROOT, stack } from "../helpers/stack.ts";
import { hydrogens } from "./hydrogens.ts";
import { addStructure, refusal, run, succeeded, workerArgv, workerInput, workerSucceeds } from "./support.ts";

const MIB = 1024 * 1024;
const HEADROOM_MIB = 512;

type Case = { name: string; attemptId: string; input: RecipeInput; projectId: string; memoryMib: number };
const cases: Case[] = [];
const rows: (EstimateRow & { wallMs: number; minimalAsMib?: number })[] = [];

const simpleCubic = (cells: number): MaterialsStructure => {
  const built = buildLattice({ kind: "sc", cells: [cells, cells, cells], density: 0.8442 });
  if (!built.ok) throw new Error(built.error.message);
  return built.value;
};

/** Samples VmHWM without a pause, so that a run of a few milliseconds is caught. Prints the worker's output, then the peak. */
const PEAK = `
import subprocess, sys, tempfile
with tempfile.TemporaryFile() as output:
    child = subprocess.Popen(sys.argv[1:], stdout=output)
    peak = 0
    while child.poll() is None:
        with open(f"/proc/{child.pid}/status") as status:
            peak = max([peak, *(int(line.split()[1]) for line in status if line.startswith("VmHWM:"))])
    output.seek(0)
    sys.stdout.write(output.read().decode())
print(peak)
`;

/** VmHWM of a run by hand, for a case too short for the scheduler to sample. */
async function peakByHand(attemptId: string, inputs: RecipeInput["inputs"]): Promise<number | null> {
  const input = await workerInput(attemptId, inputs);
  const done = await engineExec(["python3", "-c", PEAK, ...workerArgv(input.binary)], { stdin: input.stdin, put: { in: input.dir } });
  const lines = done.stdout.trim().split("\n");
  const kib = Number(lines.pop());
  // A worker that did not finish its run says nothing about the run's memory.
  expect(succeeded(lines.join("\n")), `hand run of ${attemptId}: ${lines.at(-1)}`).toBe(true);
  return kib > 0 ? Math.ceil(kib / 1024) : null;
}

async function measure(name: string, projectId: string, input: RecipeInput): Promise<string> {
  const recipe = await unwrap(api().createRecipe(projectId, input));
  const { attempt } = await submit(projectId, input);
  const last = await settle(attempt.id, 900_000);
  expect(last.state, `${name}: ${last.errorCode}`).toBe("succeeded");
  const terminal = (await stack("logs")).split("\n")
    .filter((l) => l.includes('"attempt_terminal"') && l.includes(attempt.id))
    .map((l) => JSON.parse(l) as { rss_peak_mib: number | null; wall_ms: number });
  expect(terminal).toHaveLength(1);
  let rss = terminal[0].rss_peak_mib;
  if (rss === null || rss <= 1) rss = await peakByHand(attempt.id, input.inputs);
  const stored = await unwrap(api().listArtifacts(attempt.id));
  rows.push({
    case: name, memoryMib: recipe.estimate.memoryMib, rssMib: rss, outputBytes: recipe.estimate.outputBytes,
    storedBytes: stored.artifacts.reduce((sum, a) => sum + a.bytes, 0), wallMs: terminal[0].wall_ms,
  });
  cases.push({ name, attemptId: attempt.id, input, projectId, memoryMib: recipe.estimate.memoryMib });
  return attempt.id;
}

test.describe.configure({ mode: "serial", timeout: 3_600_000 });

test("E06 T-M-S22 estimates cover real use", async () => {
  const materials = (await newProject("materials", "E06")).id;
  const quantum = (await newProject("quantum", "E06")).id;
  const md = (steps: number, sampling: object) => ({ ...mdParameters(steps), sampling });
  const at = async (structure: MaterialsStructure) => addStructure(materials, structure);
  const s256 = await at(fcc(4));
  const s32768 = await at(simpleCubic(32));
  const s864 = await at(fcc(6));
  const input = (structureId: string, action: RecipeInput["action"], parameters: Record<string, unknown>, inputs: RecipeInput["inputs"] = []): RecipeInput =>
    ({ structureId, action, seed: 5, parameters, inputs });
  const every = { warmup_steps: 0, thermo_stride: 10, trajectory_stride: 100 };

  const md256 = await measure("md 256", materials, input(s256, "md", md(10_000, every)));
  expect(rows.at(-1)!.wallMs).toBeLessThanOrEqual(120_000);
  await measure("md 32768", materials, input(s32768, "md", md(100, every)));
  await measure("mc 864", materials, input(s864, "mc", {
    ...materialsParameters(), neighbors: { kind: "direct" },
    sampler: { kind: "mc_nvt", temperature: 1.2, moves: 1000, initial_step: 0.1, tune_moves: true },
  }));

  const moved = fcc(4);
  moved.atoms.positions[0][0] += 0.1;
  const vacant = structuredClone(moved);
  for (const column of [vacant.atoms.ids, vacant.atoms.species_index, vacant.atoms.positions, vacant.atoms.images]) column.pop();
  const movedId = await at(moved);
  const relax = { ...materialsParameters(), sampling: every, sampler: { kind: "relax", force_tol: 1e-4, energy_tol: 1e-8, max_steps: 2000 } };
  const pristine = await measure("relax 256", materials, input(movedId, "relax", relax));
  const defect = await measure("relax 255", materials, input(await at(vacant), "relax", relax));
  const analyze = (definition: object) => ({ ...materialsParameters(), definition });
  const fromMd = [{ name: "run" as const, attemptId: md256 }];
  await measure("rdf", materials, input(s256, "analyze", analyze({ kind: "rdf", bins: 100, r_max: 3 }), fromMd));
  await measure("msd", materials, input(s256, "analyze", analyze({ kind: "msd", max_lag_frames: 50 }), fromMd));
  await measure("vacancy_formation", materials, input(movedId, "analyze", analyze({ kind: "vacancy_formation" }),
    [{ name: "pristine", attemptId: pristine }, { name: "vacancy", attemptId: defect }]));

  // 64 AOs from 32 atoms in 6-31g: the same arrays as 64 atoms in sto-3g with a quarter of the primitive work.
  const big = await addStructure(quantum, hydrogens(32));
  for (const provider of ["dense", "packed", "direct"]) {
    const parameters = { ...scfParameters(), basis: { name: "6-31g" }, integrals: { provider, screening_threshold: 0 } };
    await measure(`scf 64 ${provider}`, quantum, input(big, "scf", parameters));
    expect(rows.at(-1)!.outputBytes, "64 basis functions").toBe(32 * 64 * 64 + 8 * MIB);
  }
  const small = await addStructure(quantum, h2());
  const scf = await run(quantum, input(small, "scf", scfParameters()), "succeeded", 900_000);
  await measure("field 128", quantum, input(small, "field", fieldParameters("density", 0, 128, 6), [{ name: "scf", attemptId: scf }]));

  expect(rows).toHaveLength(12);
  expect(estimateViolations(rows)).toEqual([]);
  // F5: one estimate lowered below real use is reported.
  expect(estimateViolations([{ ...rows[0], memoryMib: rows[0].rssMib! - 1 }])).toHaveLength(1);

  const small256 = input(s256, "md", { ...mdParameters(1000), execution: { backend: "scalar", threads: 1, memory_budget_mib: 1 } });
  const refused = await refusal(api().createRecipe(materials, small256));
  expect([refused.status, refused.code]).toEqual([422, "scientific_validation"]);
  expect(refused.issues.map((i) => i.code)).toContain("budget_exceeded");
});

/** Below the size of either binary, so nothing can be loaded: the bisection has a real lower bound (F6). */
const LOWER_BYTES = 512 * 1024;

test("E07 each worker succeeds with --as at the estimate plus 512 MiB", async () => {
  expect(cases.length).toBeGreaterThan(0);
  for (const [i, c] of cases.entries()) {
    const input = await workerInput(c.attemptId, c.input.inputs);
    // F6: the lower bound is asserted to fail inside minimalPassing.
    const minimal = await minimalPassing((bytes) => workerSucceeds(input, bytes), LOWER_BYTES, (c.memoryMib + HEADROOM_MIB) * MIB, 16 * MIB);
    rows[i].minimalAsMib = minimal / MIB;
    expect(minimal, c.name).toBeLessThanOrEqual((c.memoryMib + HEADROOM_MIB) * MIB);
    console.log(`${c.name}: smallest --as ${minimal / MIB} MiB, estimate ${c.memoryMib} MiB`);
  }
  // The tightest budget the platform can set for the biggest case of each edition.
  for (const edition of ["md 32768", "scf 64 dense"]) {
    const c = cases.find((x) => x.name === edition)!;
    const execution = { backend: "scalar", threads: 1, memory_budget_mib: c.memoryMib };
    await run(c.projectId, { ...c.input, parameters: { ...c.input.parameters, execution } }, "succeeded", 900_000);
  }
});

test.afterAll(() => {
  const dir = join(ROOT, "release", "evidence", planNumber());
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "limits.json"), `${JSON.stringify(rows, null, 2)}\n`);
});
