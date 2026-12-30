// E03, E04: scf and field, judged against committed PySCF reference cases and a Python density.
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import type { BasisSet, QuantumStructure } from "@bstudio/contracts";
import { api, newProject, unwrap } from "../helpers/api.ts";
import { h2o, scfParameters } from "../helpers/examples.ts";
import { ROOT } from "../helpers/stack.ts";
import { addStructure, expectApiServes, files, python, refusal, run, summaryValue, type Files } from "./support.ts";

const T_PYSCF = 1e-7;
const T_SCF = 1e-8;
const SCF_FILES = ["coefficients.bsar", "density.bsar", "diagnostics.jsonl", "manifest.json", "orbital_energies.bsar", "overlap.bsar", "scf_trace.bsar"];
const FIELD_FILES = ["diagnostics.jsonl", "field.bsar", "manifest.json"];

/** The density of P at ten grid points, computed from the basis without any product code. */
const DENSITY = `
import json, math, sys
d = json.load(sys.stdin)
def df(n): return math.prod(range(n, 0, -2)) if n > 0 else 1
def norm(a, lmn):
    l = sum(lmn)
    return (2 * a / math.pi) ** 0.75 * math.sqrt((4 * a) ** l / math.prod(df(2 * i - 1) for i in lmn))
aos = []
for atom in d["atoms"]:
    for shell in sorted((s for s in d["shells"] if s["z"] == atom["z"]), key=lambda s: s["l"]):
        for lmn in ([(0, 0, 0)] if shell["l"] == 0 else [(1, 0, 0), (0, 1, 0), (0, 0, 1)]):
            w = [c * norm(a, lmn) for a, c in zip(shell["exponents"], shell["coefficients"])]
            l = sum(lmn)
            self_overlap = sum(wi * wj * (math.pi / (a + b)) ** 1.5 * math.prod(df(2 * i - 1) for i in lmn) / (2 * (a + b)) ** l
                               for a, wi in zip(shell["exponents"], w) for b, wj in zip(shell["exponents"], w))
            aos.append((atom["xyz_bohr"], lmn, shell["exponents"], [x / math.sqrt(self_overlap) for x in w]))
n = len(aos)
out = []
for point in d["points"]:
    chi = []
    for center, lmn, exps, w in aos:
        r = [p - c for p, c in zip(point, center)]
        r2 = sum(x * x for x in r)
        chi.append(math.prod(x ** k for x, k in zip(r, lmn)) * sum(wi * math.exp(-a * r2) for a, wi in zip(exps, w)))
    out.append(sum(chi[i] * d["p"][i * n + j] * chi[j] for i in range(n) for j in range(n)))
print(json.dumps(out))
`;

type Reference = { atoms: { z: number; xyz_bohr: number[] }[]; charge: number; basis: string; e_total: number };
const reference = (name: string): Reference => JSON.parse(readFileSync(`${ROOT}/fixtures/reference/quantum/pyscf/${name}.json`, "utf-8")) as Reference;

const structureOf = (r: Reference): QuantumStructure =>
  ({ schema: "structure.quantum/1", atoms: r.atoms.map((a, i) => ({ id: i + 1, z: a.z, xyz_bohr: a.xyz_bohr })), charge: r.charge, multiplicity: 1 }) as QuantumStructure;

/** A grid of `points` per side around the molecule with `margin` bohr on every side. */
function grid(atoms: Reference["atoms"], points: number, margin: number) {
  const low = [0, 1, 2].map((a) => Math.min(...atoms.map((x) => x.xyz_bohr[a])) - margin);
  const step = [0, 1, 2].map((a) => (Math.max(...atoms.map((x) => x.xyz_bohr[a])) + margin - low[a]) / (points - 1));
  return { origin: low, axes: [[step[0], 0, 0], [0, step[1], 0], [0, 0, step[2]]], shape: [points, points, points] };
}

async function fieldRun(projectId: string, structureId: string, scf: string, quantity: string, box: ReturnType<typeof grid>): Promise<Files> {
  const attempt = await run(projectId, {
    structureId, action: "field", seed: 1, parameters: { ...scfParameters(), quantity, orbital_index: 0, grid: box },
    inputs: [{ name: "scf", attemptId: scf }],
  });
  const stored = await files(attempt);
  expect(stored.names).toEqual(FIELD_FILES);
  await expectApiServes(attempt, stored);
  return stored;
}

for (const name of ["h2-sto3g", "h2o-sto3g"]) {
  test(`E03 scf and field of ${name}`, async () => {
    const expected = reference(name);
    const electrons = expected.atoms.reduce((sum, a) => sum + a.z, 0) - expected.charge;
    const projectId = (await newProject("quantum", `E03 ${name}`)).id;
    const structureId = await addStructure(projectId, structureOf(expected));
    const scf = await run(projectId, { structureId, action: "scf", seed: 1, parameters: scfParameters(), inputs: [] });
    const stored = await files(scf);
    expect(stored.names).toEqual(SCF_FILES);
    await expectApiServes(scf, stored);
    expect(Math.abs(summaryValue(stored.manifest, "e_total") - expected.e_total)).toBeLessThanOrEqual(T_PYSCF);
    const density = stored.array("density.bsar").values;
    const overlap = stored.array("overlap.bsar").values;
    let trace = 0;
    for (let i = 0; i < density.length; i++) trace += density[i] * overlap[i];
    expect(Math.abs(trace - electrons)).toBeLessThanOrEqual(T_SCF);

    const box = grid(expected.atoms, 64, 6);
    const volume = box.axes[0][0] * box.axes[1][1] * box.axes[2][2];
    const values = (await fieldRun(projectId, structureId, scf, "density", box)).array("field.bsar");
    expect(values.shape).toEqual([64, 64, 64]);
    if (name === "h2-sto3g") {
      const integral = (field: ArrayLike<number>, f: (v: number) => number) => {
        let sum = 0;
        for (let i = 0; i < field.length; i++) sum += f(field[i]);
        return sum * volume;
      };
      expect(Math.abs(integral(values.values, (v) => v) / 2 - 1)).toBeLessThanOrEqual(0.01);
      const orbital = (await fieldRun(projectId, structureId, scf, "orbital", box)).array("field.bsar").values;
      expect(Math.abs((2 * integral(orbital, (v) => v * v)) / 2 - 1)).toBeLessThanOrEqual(0.01);
      return;
    }
    // The oxygen 1s core is too narrow to integrate on this grid, so ten points are compared instead.
    const { editions } = await unwrap(api().capabilities());
    const basis: BasisSet = editions.find((e) => e.edition === "quantum")!.basisSets.find((b) => b.name === expected.basis)!;
    const indices = Array.from({ length: 10 }, (_, k) => [20 + 2 * k, 30 + (k % 4), 24 + 3 * k]);
    const points = indices.map((ijk) => ijk.map((n, a) => box.origin[a] + n * box.axes[a][a]));
    const computed = JSON.parse(python(DENSITY, [], JSON.stringify({ atoms: expected.atoms, shells: basis.shells, p: Array.from(density), points }))) as number[];
    expect(computed).toHaveLength(10);
    indices.forEach(([i, j, k], n) => {
      const value = values.values[(i * 64 + j) * 64 + k];
      expect(Math.abs(value - computed[n])).toBeLessThanOrEqual(1e-8 * Math.abs(computed[n]));
    });
  });
}

test("E04 a nonconverged run stores no energy and feeds nothing", async () => {
  const projectId = (await newProject("quantum", "E04")).id;
  const structureId = await addStructure(projectId, h2o());
  const scf = (iterations: number) => ({ structureId, action: "scf" as const, seed: 1, parameters: scfParameters(iterations), inputs: [] });
  const stopped = await run(projectId, scf(1), "nonconverged");
  expect((await unwrap(api().getAttempt(stopped))).validity).toBe("partial");
  const stored = await files(stopped);
  expect(stored.names).toEqual(["diagnostics.jsonl", "manifest.json", "overlap.bsar", "scf_trace.bsar"]);
  const summary = Object.keys(stored.manifest.summary);
  expect(summary).not.toContain("e_total");
  expect(summary).not.toContain("e_electronic");

  const good = await run(projectId, scf(100));
  const field = (attemptId: string) => ({
    structureId, action: "field" as const, seed: 1,
    parameters: { ...scfParameters(), quantity: "density", orbital_index: 0, grid: grid([{ z: 8, xyz_bohr: [0, 0, 0] }], 16, 4) },
    inputs: [{ name: "scf" as const, attemptId }],
  });
  const refused = await refusal(api().createRecipe(projectId, field(stopped)));
  expect([refused.status, refused.code]).toEqual([422, "scientific_validation"]);
  expect(refused.issues.map((i) => i.code)).toContain("input_not_accepted");
  const compared = await refusal(api().createComparison({ attemptIds: [good, stopped], allowModelDifference: false }));
  expect([compared.status, compared.code]).toEqual([422, "scientific_validation"]);
  await run(projectId, field(good));
});
