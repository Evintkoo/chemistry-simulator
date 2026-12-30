import type { CanonicalStructure, RecipeInput } from "@bstudio/contracts";
import { describe, expect, it } from "vitest";
import {
  BASIS, box, common, grid, h2, lattice, MATERIALS, mc, md, model, QUANTUM, relax, request, SAMPLERS, scf, scfParameters,
} from "./fixtures.ts";
import { validateRecipe } from "./validate.ts";
import type { EditionCaps, InputRun, ValidatedRecipe } from "./validate.ts";

const solid = lattice(4, 0.8442);

function accept(s: CanonicalStructure, input: RecipeInput, caps: EditionCaps = MATERIALS, runs: InputRun[] = []): ValidatedRecipe {
  const got = validateRecipe(s, input, caps, runs);
  if (!got.ok) throw new Error(`${got.error.message} ${JSON.stringify(got.error.issues)}`);
  return got.value;
}

function refuse(
  s: CanonicalStructure, input: RecipeInput, code: string, path: string | null, caps: EditionCaps = MATERIALS,
  runs: InputRun[] = [], reason?: string,
) {
  const got = validateRecipe(s, input, caps, runs);
  expect(got).toMatchObject({ ok: false, error: { code } });
  if (got.ok) return;
  if (path !== null) expect(got.error.issues![0].path).toBe(path);
  if (reason !== undefined) expect(got.error.issues![0].code).toBe(reason);
}

const inputRun = (name: string, v: ValidatedRecipe, more: Partial<InputRun> = {}): InputRun =>
  ({ name, config: v.config, sha256: "b".repeat(64), ...more });
const use = (name: "run" | "pristine" | "vacancy" | "scf") => ({ name, attemptId: name });

const scfRun = () => inputRun("scf", accept(h2(), scf(), QUANTUM));
const field = (change: Record<string, unknown> = {}) =>
  request("field", { ...scfParameters, quantity: "density", orbital_index: 0, grid, ...change }, [use("scf")]);

const mdRun = () => inputRun("run", accept(solid, md()));
const analyze = (definition: Record<string, unknown>, change: Record<string, unknown> = {}) =>
  request("analyze", { ...common, definition, ...change }, [use("run")]);
const rdf = (bins = 100, r_max = 2) => analyze({ kind: "rdf", bins, r_max });
const msd = (max_lag_frames: number) => analyze({ kind: "msd", max_lag_frames });

it("composes a config with the request's parameters", () => {
  expect(accept(solid, md()).config).toEqual({
    schema_version: "1.0", edition: "materials", action: "md", units: "lj_reduced", seed: 123456, structure: solid,
    ...common, sampler: SAMPLERS.md,
  });
});

it("rule R1", () => {
  refuse(solid, md({ extra: 1 }), "validation", null);
  refuse(solid, md({ sampler: undefined }), "validation", null);
  refuse(solid, md({ remove_com: "yes" }), "validation", "/remove_com");
  refuse(solid, md({ execution: { ...common.execution, threads: 2 } }), "validation", "/execution/threads");
  refuse(solid, md({ execution: { ...common.execution, backend: "simd" } }), "validation", "/execution/backend");
  refuse(solid, md({ definition: { kind: "rdf", bins: 1, r_max: 1 } }), "validation", null);
  refuse(solid, md({ initial_temperature: Infinity }), "validation", "/initial_temperature");
  refuse(solid, md({ structure: box() }), "validation", "/parameters/structure");
  refuse(h2(), scf({ sampler: SAMPLERS.md }), "validation", null, QUANTUM);
  accept(solid, md());
});

it("rule R2", () => {
  const budget = (mib: number) => md({ execution: { ...common.execution, memory_budget_mib: mib } });
  const path = "/execution/memory_budget_mib";
  refuse(solid, budget(1), "scientific_validation", path, MATERIALS, [], "budget_exceeded");
  refuse(solid, budget(4097), "scientific_validation", path);
  accept(solid, budget(4096));
  refuse(solid, budget(1025), "scientific_validation", path, { ...MATERIALS, totalMib: 1024 });
  accept(solid, budget(1024), { ...MATERIALS, totalMib: 1024 });
  // 32768 atoms with a frame at every one of 10^5 steps is far above 2 GiB of output.
  const heavy = md({ sampler: { kind: "nve", dt: 0.002, steps: 100000 }, sampling: { ...common.sampling, trajectory_stride: 1 },
    execution: { ...common.execution, memory_budget_mib: 4096 } });
  refuse(lattice(20, 0.8442), heavy, "scientific_validation", path, MATERIALS, [], "budget_exceeded");
});

it("rule R3", () => {
  refuse(solid, md(), "unsupported", "/action", { actions: ["mc"], basisSets: [] });
});

it("rule R4", () => {
  const run = mdRun();
  refuse(solid, rdf(), "scientific_validation", "/inputs", MATERIALS, [], "input_not_accepted");
  refuse(solid, rdf(), "scientific_validation", "/inputs", MATERIALS, [{ ...run, state: "succeeded", validity: "partial" }]);
  refuse(solid, rdf(), "scientific_validation", "/inputs", MATERIALS, [{ ...run, state: "nonconverged" }]);
  refuse(solid, { ...rdf(), inputs: [use("pristine")] }, "validation", "/inputs", MATERIALS, [run]);
  refuse(solid, { ...md(), inputs: [use("run")] }, "validation", "/inputs", MATERIALS, [run]);
  accept(solid, rdf(), MATERIALS, [{ ...run, state: "succeeded", validity: "accepted" }]);
});

it("rule M1", () => {
  const s = box();
  const bad = (change: Record<string, unknown>) => ({ ...s, ...change }) as typeof s;
  for (const structure of [
    bad({ atoms: { ids: [], species_index: [], positions: [], images: [] } }),
    bad({ atoms: { ...s.atoms, ids: [1, 1] } }),
    bad({ species: ["A", "B"] }),
    bad({ atoms: { ...s.atoms, species_index: [0, 1] } }),
    bad({ cell: [6, 0, 6] }),
  ]) refuse(structure, md(), "scientific_validation", "/structure");
  accept(s, md());
});

it("rule M2", () => {
  const pair = (gap: number) => ({ ...box(), atoms: { ...box().atoms, positions: [[0, 0, 0], [gap, 0, 0]] } }) as ReturnType<typeof box>;
  refuse(pair(0.49), md(), "scientific_validation", "/structure", MATERIALS, [], "overlapping_atoms");
  refuse(pair(5.6), md(), "scientific_validation", "/structure", MATERIALS, [], "overlapping_atoms");
  accept(pair(0.51), md());
});

it("rule M3", () => {
  for (const change of [{ sigma: 0 }, { epsilon: -1 }, { cutoff: 0 }]) {
    refuse(box(), md({ model: { ...model, ...change } }), "scientific_validation", "/model");
  }
  refuse(box(), md({ neighbors: { kind: "verlet", skin: -0.1 } }), "scientific_validation", "/neighbors/skin");
  accept(box(), md({ neighbors: { kind: "verlet", skin: 0 } }));
});

it("rule M4", () => {
  accept(box(), md({ neighbors: { kind: "verlet", skin: 0.5 } }));
  refuse(box(), md({ neighbors: { kind: "verlet", skin: 0.51 } }), "scientific_validation", "/model/cutoff");
  accept(box(), md({ neighbors: { kind: "direct" }, model: { ...model, cutoff: 3 } }));
  refuse(box(), md({ neighbors: { kind: "direct" }, model: { ...model, cutoff: 3.01 } }), "scientific_validation", "/model/cutoff");
});

it("rule M5", () => {
  refuse(box(), mc({ neighbors: { kind: "verlet", skin: 0.3 } }), "unsupported", "/neighbors/kind");
  accept(box(), mc());
});

it("rule M6", () => {
  refuse(box(), md({ initial_temperature: 0 }), "scientific_validation", "/initial_temperature");
  refuse(box(), mc({ initial_temperature: -1 }), "scientific_validation", "/initial_temperature");
  accept(box(), relax({ initial_temperature: 0 }));
});

it("rule M7", () => {
  refuse(box(), md({ sampler: { ...SAMPLERS.md, dt: 0 } }), "scientific_validation", "/sampler/dt");
  for (const [key, value] of [["temperature", 0], ["initial_step", 0], ["moves", 0]] as const) {
    refuse(box(), mc({ sampler: { ...SAMPLERS.mc, [key]: value }, sampling: { ...common.sampling, warmup_steps: 0 } }),
      "scientific_validation", `/sampler/${key}`);
  }
  for (const [key, value] of [["force_tol", 0], ["energy_tol", -1], ["max_steps", 0]] as const) {
    refuse(box(), relax({ sampler: { ...SAMPLERS.relax, [key]: value } }), "scientific_validation", `/sampler/${key}`);
  }
  accept(box(), relax({ sampler: { ...SAMPLERS.relax, energy_tol: 0, max_steps: 1 } }));
});

it("rule M8", () => {
  const sampling = (change: Record<string, number>) => md({ sampling: { ...common.sampling, ...change } });
  refuse(box(), sampling({ thermo_stride: 0 }), "scientific_validation", "/sampling/thermo_stride");
  refuse(box(), sampling({ trajectory_stride: 0 }), "scientific_validation", "/sampling/trajectory_stride");
  accept(box(), sampling({ warmup_steps: 10000 }));
  refuse(box(), sampling({ warmup_steps: 10001 }), "scientific_validation", "/sampling/warmup_steps");
  refuse(box(), mc({ sampling: { ...common.sampling, warmup_steps: 10001 } }), "scientific_validation", "/sampling/warmup_steps");
});

it("rule M9", () => {
  refuse(box(1), md(), "scientific_validation", "/remove_com");
  accept(box(1), md({ remove_com: false }));
});

it("rule M10", () => {
  const runs = [mdRun()];
  const half = solid.cell[0] / 2;
  refuse(solid, rdf(0), "scientific_validation", "/definition/bins", MATERIALS, runs);
  refuse(solid, rdf(10001), "scientific_validation", "/definition/bins", MATERIALS, runs);
  refuse(solid, rdf(100, 0), "scientific_validation", "/definition/r_max", MATERIALS, runs);
  refuse(solid, rdf(100, half * 1.001), "scientific_validation", "/definition/r_max", MATERIALS, runs);
  accept(solid, rdf(10000, half), MATERIALS, runs);
  const lonely = [inputRun("run", accept(box(1), md({ remove_com: false })))];
  refuse(box(1), analyze({ kind: "rdf", bins: 10, r_max: 2 }, { remove_com: false }), "scientific_validation",
    "/definition/kind", MATERIALS, lonely);
});

it("rule M11", () => {
  const runs = [mdRun()]; // floor(10000/100) - floor(2000/100) = 80 frames
  accept(solid, msd(79), MATERIALS, runs);
  refuse(solid, msd(80), "scientific_validation", "/definition/max_lag_frames", MATERIALS, runs);
  refuse(solid, msd(0), "scientific_validation", "/definition/max_lag_frames", MATERIALS, runs);
});

it("rule M12", () => {
  const runs = [inputRun("run", accept(solid, mc()))];
  refuse(solid, msd(5), "unsupported", "/definition/kind", MATERIALS, runs, "unsupported_model");
  accept(solid, rdf(), MATERIALS, runs);
});

it("rule M13", () => {
  const runs = [mdRun()];
  refuse(lattice(4, 0.8), rdf(), "scientific_validation", "/structure", MATERIALS, runs);
  refuse(solid, analyze({ kind: "rdf", bins: 100, r_max: 2 }, { model: { ...model, sigma: 1.01 } }),
    "scientific_validation", "/model", MATERIALS, runs);
});

it("rule M14", () => {
  const less = {
    ...solid,
    atoms: {
      ids: solid.atoms.ids.slice(1), species_index: solid.atoms.species_index.slice(1),
      positions: solid.atoms.positions.slice(1), images: solid.atoms.images.slice(1),
    },
  } as typeof solid;
  const pristine = inputRun("pristine", accept(solid, relax()));
  const vacancy = inputRun("vacancy", accept(less, relax()));
  const request_ = request("analyze", { ...common, definition: { kind: "vacancy_formation" } }, [use("pristine"), use("vacancy")]);
  // The config holds the pristine structure even when another revision is sent.
  expect((accept(less, request_, MATERIALS, [pristine, vacancy]).config as unknown as { structure: unknown }).structure).toEqual(solid);
  refuse(solid, request_, "scientific_validation", "/inputs", MATERIALS, [pristine, inputRun("vacancy", accept(solid, relax()))]);
  refuse(solid, request_, "scientific_validation", "/inputs", MATERIALS,
    [pristine, inputRun("vacancy", accept(less, relax({ model: { ...model, epsilon: 2 } })))]);
});

describe("quantum", () => {
  it("embeds the catalog entry", () => {
    expect((accept(h2(), scf(), QUANTUM).config as unknown as { basis: unknown }).basis).toEqual(BASIS);
  });

  const molecule = (atoms: unknown[], change: Record<string, unknown> = {}) =>
    ({ ...h2(), atoms, ...change }) as ReturnType<typeof h2>;
  const atom = (id: number, z: number, x = id) => ({ id, z, xyz_bohr: [2 * x, 0, 0] });
  const atoms = (n: number, z = 1) => Array.from({ length: n }, (_, i) => atom(i + 1, z));

  it("rule Q1", () => {
    for (const list of [[], atoms(65), [atom(1, 1, 0), atom(1, 1, 1)]]) {
      refuse(molecule(list), scf(), "scientific_validation", "/structure/atoms", QUANTUM);
    }
    accept(molecule(atoms(64)), scf(), QUANTUM);
  });

  it("rule Q2", () => {
    refuse(molecule([atom(1, 1), atom(2, 11)]), scf(), "unsupported", "/structure/atoms/1/z", QUANTUM);
    refuse(h2(), scf({ basis: { name: "cc-pvdz" } }), "unsupported", "/basis", QUANTUM);
    refuse(h2(), scf({ basis: { name: "test", shells: BASIS.shells } }), "unsupported", "/basis", QUANTUM);
    refuse(h2(), scf({ method: "uhf" }), "unsupported", "/method", QUANTUM);
    accept(h2(), scf(), QUANTUM);
  });

  it("rule Q3", () => {
    refuse(molecule(h2().atoms, { multiplicity: 3 }), scf(), "scientific_validation", "/structure/multiplicity", QUANTUM);
  });

  it("rule Q4", () => {
    for (const charge of [1, 2]) refuse(molecule(h2().atoms, { charge }), scf(), "scientific_validation", "/structure/charge", QUANTUM);
    accept(molecule(h2().atoms, { charge: -2 }), scf(), QUANTUM);
  });

  it("rule Q5", () => {
    refuse(h2(0.099), scf(), "scientific_validation", "/structure", QUANTUM, [], "overlapping_atoms");
    accept(h2(0.101), scf(), QUANTUM);
  });

  it("rule Q6", () => {
    // O has 5 functions and H 1: 12 O + 4 H = 64, 12 O + 6 H = 66.
    const mix = (h: number) => molecule([...atoms(12, 8), ...Array.from({ length: h }, (_, i) => atom(13 + i, 1))]);
    accept(mix(4), scf(), QUANTUM);
    refuse(mix(6), scf(), "scientific_validation", "/basis", QUANTUM, [], "budget_exceeded");
  });

  it("rule Q7", () => {
    const options = (change: Record<string, number>) => scf({ scf: { ...scfParameters.scf, ...change } });
    for (const value of [0, 1001]) {
      refuse(h2(), options({ max_iterations: value }), "scientific_validation", "/scf/max_iterations", QUANTUM);
    }
    for (const value of [-0.1, 1]) refuse(h2(), options({ damping: value }), "scientific_validation", "/scf/damping", QUANTUM);
    accept(h2(), options({ max_iterations: 1000, damping: 0.99 }), QUANTUM);
    accept(h2(), options({ max_iterations: 1 }), QUANTUM);
  });

  it("rule Q8", () => {
    for (const shape of [[0, 8, 8], [8, 129, 8]]) {
      refuse(h2(), field({ grid: { ...grid, shape } }), "scientific_validation", "/grid/shape", QUANTUM, [scfRun()]);
    }
    const flat = { ...grid, axes: [[1, 0, 0], [0, 1, 0], [1, 1, 0]] };
    refuse(h2(), field({ grid: flat }), "scientific_validation", "/grid/axes", QUANTUM, [scfRun()]);
    accept(h2(), field({ grid: { ...grid, shape: [1, 128, 8] } }), QUANTUM, [scfRun()]);
  });

  it("rule Q9", () => {
    for (const orbital_index of [-1, 2]) {
      refuse(h2(), field({ orbital_index }), "scientific_validation", "/orbital_index", QUANTUM, [scfRun()]);
    }
    refuse(h2(), field({ orbital_index: 0.5 }), "validation", "/orbital_index", QUANTUM, [scfRun()]);
    accept(h2(), field({ orbital_index: 1 }), QUANTUM, [scfRun()]);
  });

  it("rule Q10", () => {
    refuse(h2(1.5), field(), "scientific_validation", "/inputs", QUANTUM, [scfRun()]);
    const other: EditionCaps = { ...QUANTUM, basisSets: [{ ...BASIS, sha256: "c".repeat(64) }] };
    refuse(h2(), field(), "scientific_validation", "/inputs", other, [scfRun()]);
    accept(h2(), field(), QUANTUM, [scfRun()]);
  });
});
