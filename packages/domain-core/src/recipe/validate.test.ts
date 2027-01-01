import type { CanonicalStructure, RecipeInput } from "@bstudio/contracts";
import { describe, expect, it } from "vitest";
import {
  BASIS, box, common, grid, h2, lattice, MATERIALS, mc, md, model, QUANTUM, relax, request, SAMPLERS, scf, scfParameters,
} from "./fixtures.ts";
import { validateRecipe } from "./validate.ts";
import type { EditionCaps, InputRun, ValidatedRecipe } from "./validate.ts";

const solid = lattice(4, 0.8442);

function expectAccepted(s: CanonicalStructure, input: RecipeInput, caps: EditionCaps = MATERIALS, runs: InputRun[] = []): ValidatedRecipe {
  const got = validateRecipe(s, input, caps, runs);
  if (!got.ok) throw new Error(`${got.error.message} ${JSON.stringify(got.error.issues)}`);
  return got.value;
}

function expectRefused(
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

const scfRun = () => inputRun("scf", expectAccepted(h2(), scf(), QUANTUM));
const field = (change: Record<string, unknown> = {}) =>
  request("field", { ...scfParameters, quantity: "density", orbital_index: 0, grid, ...change }, [use("scf")]);

const mdRun = () => inputRun("run", expectAccepted(solid, md()));
const analyze = (definition: Record<string, unknown>, change: Record<string, unknown> = {}) =>
  request("analyze", { ...common, definition, ...change }, [use("run")]);
const rdf = (bins = 100, r_max = 2) => analyze({ kind: "rdf", bins, r_max });
const msd = (max_lag_frames: number) => analyze({ kind: "msd", max_lag_frames });

it("composes a config with the request's parameters", () => {
  expect(expectAccepted(solid, md()).config).toEqual({
    schema_version: "1.0", edition: "materials", action: "md", units: "lj_reduced", seed: 123456, structure: solid,
    ...common, sampler: SAMPLERS.md,
  });
});

it("rule R1", () => {
  expectRefused(solid, md({ extra: 1 }), "validation", null);
  expectRefused(solid, md({ sampler: undefined }), "validation", null);
  expectRefused(solid, md({ remove_com: "yes" }), "validation", "/remove_com");
  expectRefused(solid, md({ execution: { ...common.execution, threads: 2 } }), "validation", "/execution/threads");
  expectRefused(solid, md({ execution: { ...common.execution, backend: "simd" } }), "validation", "/execution/backend");
  expectRefused(solid, md({ definition: { kind: "rdf", bins: 1, r_max: 1 } }), "validation", null);
  expectRefused(solid, md({ initial_temperature: Infinity }), "validation", "/initial_temperature");
  expectRefused(solid, md({ structure: box() }), "validation", "/parameters/structure");
  expectRefused(h2(), scf({ sampler: SAMPLERS.md }), "validation", null, QUANTUM);
  expectAccepted(solid, md());
});

it("rule R2", () => {
  const budget = (mib: number) => md({ execution: { ...common.execution, memory_budget_mib: mib } });
  const path = "/execution/memory_budget_mib";
  expectRefused(solid, budget(1), "scientific_validation", path, MATERIALS, [], "budget_exceeded");
  expectRefused(solid, budget(4097), "scientific_validation", path);
  expectAccepted(solid, budget(4096));
  expectRefused(solid, budget(1025), "scientific_validation", path, { ...MATERIALS, totalMib: 1024 });
  expectAccepted(solid, budget(1024), { ...MATERIALS, totalMib: 1024 });
  // 32768 atoms with a frame at every one of 10^5 steps is far above 2 GiB of output.
  const heavy = md({ sampler: { kind: "nve", dt: 0.002, steps: 100000 }, sampling: { ...common.sampling, trajectory_stride: 1 },
    execution: { ...common.execution, memory_budget_mib: 4096 } });
  expectRefused(lattice(20, 0.8442), heavy, "scientific_validation", path, MATERIALS, [], "budget_exceeded");
}, 60_000); // the last case validates 32000 atoms, several seconds when every line is counted

it("rule R3", () => {
  expectRefused(solid, md(), "unsupported", "/action", { actions: ["mc"], basisSets: [] });
});

it("rule R4", () => {
  const run = mdRun();
  expectRefused(solid, rdf(), "scientific_validation", "/inputs", MATERIALS, [], "input_not_accepted");
  expectRefused(solid, rdf(), "scientific_validation", "/inputs", MATERIALS, [{ ...run, state: "succeeded", validity: "partial" }]);
  expectRefused(solid, rdf(), "scientific_validation", "/inputs", MATERIALS, [{ ...run, state: "nonconverged" }]);
  expectRefused(solid, { ...rdf(), inputs: [use("pristine")] }, "validation", "/inputs", MATERIALS, [run]);
  expectRefused(solid, { ...md(), inputs: [use("run")] }, "validation", "/inputs", MATERIALS, [run]);
  expectAccepted(solid, rdf(), MATERIALS, [{ ...run, state: "succeeded", validity: "accepted" }]);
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
  ]) expectRefused(structure, md(), "scientific_validation", "/structure");
  expectAccepted(s, md());
});

it("rule M2", () => {
  const pair = (gap: number) => ({ ...box(), atoms: { ...box().atoms, positions: [[0, 0, 0], [gap, 0, 0]] } }) as ReturnType<typeof box>;
  expectRefused(pair(0.49), md(), "scientific_validation", "/structure", MATERIALS, [], "overlapping_atoms");
  expectRefused(pair(5.6), md(), "scientific_validation", "/structure", MATERIALS, [], "overlapping_atoms");
  expectAccepted(pair(0.51), md());
});

it("rule M3", () => {
  for (const change of [{ sigma: 0 }, { epsilon: -1 }, { cutoff: 0 }]) {
    expectRefused(box(), md({ model: { ...model, ...change } }), "scientific_validation", "/model");
  }
  expectRefused(box(), md({ neighbors: { kind: "verlet", skin: -0.1 } }), "scientific_validation", "/neighbors/skin");
  expectAccepted(box(), md({ neighbors: { kind: "verlet", skin: 0 } }));
});

it("rule M4", () => {
  expectAccepted(box(), md({ neighbors: { kind: "verlet", skin: 0.5 } }));
  expectRefused(box(), md({ neighbors: { kind: "verlet", skin: 0.51 } }), "scientific_validation", "/model/cutoff");
  expectAccepted(box(), md({ neighbors: { kind: "direct" }, model: { ...model, cutoff: 3 } }));
  expectRefused(box(), md({ neighbors: { kind: "direct" }, model: { ...model, cutoff: 3.01 } }), "scientific_validation", "/model/cutoff");
});

it("rule M5", () => {
  expectRefused(box(), mc({ neighbors: { kind: "verlet", skin: 0.3 } }), "unsupported", "/neighbors/kind");
  expectAccepted(box(), mc());
});

it("rule M6", () => {
  expectRefused(box(), md({ initial_temperature: 0 }), "scientific_validation", "/initial_temperature");
  expectRefused(box(), mc({ initial_temperature: -1 }), "scientific_validation", "/initial_temperature");
  expectAccepted(box(), relax({ initial_temperature: 0 }));
});

it("rule M7", () => {
  expectRefused(box(), md({ sampler: { ...SAMPLERS.md, dt: 0 } }), "scientific_validation", "/sampler/dt");
  for (const [key, value] of [["temperature", 0], ["initial_step", 0], ["moves", 0]] as const) {
    expectRefused(box(), mc({ sampler: { ...SAMPLERS.mc, [key]: value }, sampling: { ...common.sampling, warmup_steps: 0 } }),
      "scientific_validation", `/sampler/${key}`);
  }
  for (const [key, value] of [["force_tol", 0], ["energy_tol", -1], ["max_steps", 0]] as const) {
    expectRefused(box(), relax({ sampler: { ...SAMPLERS.relax, [key]: value } }), "scientific_validation", `/sampler/${key}`);
  }
  expectAccepted(box(), relax({ sampler: { ...SAMPLERS.relax, energy_tol: 0, max_steps: 1 } }));
});

it("rule M8", () => {
  const sampling = (change: Record<string, number>) => md({ sampling: { ...common.sampling, ...change } });
  expectRefused(box(), sampling({ thermo_stride: 0 }), "scientific_validation", "/sampling/thermo_stride");
  expectRefused(box(), sampling({ trajectory_stride: 0 }), "scientific_validation", "/sampling/trajectory_stride");
  expectAccepted(box(), sampling({ warmup_steps: 10000 }));
  expectRefused(box(), sampling({ warmup_steps: 10001 }), "scientific_validation", "/sampling/warmup_steps");
  expectRefused(box(), mc({ sampling: { ...common.sampling, warmup_steps: 10001 } }), "scientific_validation", "/sampling/warmup_steps");
});

it("rule M9", () => {
  expectRefused(box(1), md(), "scientific_validation", "/remove_com");
  expectAccepted(box(1), md({ remove_com: false }));
});

it("rule M10", () => {
  const runs = [mdRun()];
  const half = solid.cell[0] / 2;
  expectRefused(solid, rdf(0), "scientific_validation", "/definition/bins", MATERIALS, runs);
  expectRefused(solid, rdf(10001), "scientific_validation", "/definition/bins", MATERIALS, runs);
  expectRefused(solid, rdf(100, 0), "scientific_validation", "/definition/r_max", MATERIALS, runs);
  expectRefused(solid, rdf(100, half * 1.001), "scientific_validation", "/definition/r_max", MATERIALS, runs);
  expectAccepted(solid, rdf(10000, half), MATERIALS, runs);
  const lonely = [inputRun("run", expectAccepted(box(1), md({ remove_com: false })))];
  expectRefused(box(1), analyze({ kind: "rdf", bins: 10, r_max: 2 }, { remove_com: false }), "scientific_validation",
    "/definition/kind", MATERIALS, lonely);
});

it("rule M11", () => {
  const runs = [mdRun()]; // floor(10000/100) - floor(2000/100) = 80 frames
  expectAccepted(solid, msd(79), MATERIALS, runs);
  expectRefused(solid, msd(80), "scientific_validation", "/definition/max_lag_frames", MATERIALS, runs);
  expectRefused(solid, msd(0), "scientific_validation", "/definition/max_lag_frames", MATERIALS, runs);
});

it("rule M12", () => {
  const runs = [inputRun("run", expectAccepted(solid, mc()))];
  expectRefused(solid, msd(5), "unsupported", "/definition/kind", MATERIALS, runs, "unsupported_model");
  expectAccepted(solid, rdf(), MATERIALS, runs);
});

it("rule M13", () => {
  const runs = [mdRun()];
  expectRefused(lattice(4, 0.8), rdf(), "scientific_validation", "/structure", MATERIALS, runs);
  expectRefused(solid, analyze({ kind: "rdf", bins: 100, r_max: 2 }, { model: { ...model, sigma: 1.01 } }),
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
  const pristine = inputRun("pristine", expectAccepted(solid, relax()));
  const vacancy = inputRun("vacancy", expectAccepted(less, relax()));
  const request_ = request("analyze", { ...common, definition: { kind: "vacancy_formation" } }, [use("pristine"), use("vacancy")]);
  // The config holds the pristine structure even when another revision is sent.
  expect((expectAccepted(less, request_, MATERIALS, [pristine, vacancy]).config as unknown as { structure: unknown }).structure).toEqual(solid);
  expectRefused(solid, request_, "scientific_validation", "/inputs", MATERIALS, [pristine, inputRun("vacancy", expectAccepted(solid, relax()))]);
  expectRefused(solid, request_, "scientific_validation", "/inputs", MATERIALS,
    [pristine, inputRun("vacancy", expectAccepted(less, relax({ model: { ...model, epsilon: 2 } })))]);
});

describe("quantum", () => {
  it("embeds the catalog entry", () => {
    expect((expectAccepted(h2(), scf(), QUANTUM).config as unknown as { basis: unknown }).basis).toEqual(BASIS);
  });

  const molecule = (atoms: unknown[], change: Record<string, unknown> = {}) =>
    ({ ...h2(), atoms, ...change }) as ReturnType<typeof h2>;
  const atom = (id: number, z: number, x = id) => ({ id, z, xyz_bohr: [2 * x, 0, 0] });
  const atoms = (n: number, z = 1) => Array.from({ length: n }, (_, i) => atom(i + 1, z));

  it("rule Q1", () => {
    for (const list of [[], atoms(65), [atom(1, 1, 0), atom(1, 1, 1)]]) {
      expectRefused(molecule(list), scf(), "scientific_validation", "/structure/atoms", QUANTUM);
    }
    expectAccepted(molecule(atoms(64)), scf(), QUANTUM);
  });

  it("rule Q2", () => {
    expectRefused(molecule([atom(1, 1), atom(2, 11)]), scf(), "unsupported", "/structure/atoms/1/z", QUANTUM);
    expectRefused(h2(), scf({ basis: { name: "cc-pvdz" } }), "unsupported", "/basis", QUANTUM);
    expectRefused(h2(), scf({ basis: { name: "test", shells: BASIS.shells } }), "unsupported", "/basis", QUANTUM);
    expectRefused(h2(), scf({ method: "uhf" }), "unsupported", "/method", QUANTUM);
    expectAccepted(h2(), scf(), QUANTUM);
  });

  it("rule Q3", () => {
    expectRefused(molecule(h2().atoms, { multiplicity: 3 }), scf(), "scientific_validation", "/structure/multiplicity", QUANTUM);
  });

  it("rule Q4", () => {
    for (const charge of [1, 2]) expectRefused(molecule(h2().atoms, { charge }), scf(), "scientific_validation", "/structure/charge", QUANTUM);
    expectAccepted(molecule(h2().atoms, { charge: -2 }), scf(), QUANTUM);
  });

  it("rule Q5", () => {
    expectRefused(h2(0.099), scf(), "scientific_validation", "/structure", QUANTUM, [], "overlapping_atoms");
    expectAccepted(h2(0.101), scf(), QUANTUM);
  });

  it("rule Q6", () => {
    // O has 5 functions and H 1: 12 O + 4 H = 64, 12 O + 6 H = 66.
    const mix = (h: number) => molecule([...atoms(12, 8), ...Array.from({ length: h }, (_, i) => atom(13 + i, 1))]);
    expectAccepted(mix(4), scf(), QUANTUM);
    expectRefused(mix(6), scf(), "scientific_validation", "/basis", QUANTUM, [], "budget_exceeded");
  });

  it("rule Q7", () => {
    const options = (change: Record<string, number>) => scf({ scf: { ...scfParameters.scf, ...change } });
    for (const value of [0, 1001]) {
      expectRefused(h2(), options({ max_iterations: value }), "scientific_validation", "/scf/max_iterations", QUANTUM);
    }
    for (const value of [-0.1, 1]) expectRefused(h2(), options({ damping: value }), "scientific_validation", "/scf/damping", QUANTUM);
    expectAccepted(h2(), options({ max_iterations: 1000, damping: 0.99 }), QUANTUM);
    expectAccepted(h2(), options({ max_iterations: 1 }), QUANTUM);
  });

  it("refuses a molecule farther than 1,000,000 bohr from the origin", () => {
    const moved = (x: number) => {
      const s = structuredClone(h2()) as unknown as { atoms: { xyz_bohr: number[] }[] };
      for (const atom of s.atoms) atom.xyz_bohr[0] = x;
      return s as unknown as CanonicalStructure;
    };
    expectAccepted(moved(1e6), scf(), QUANTUM);
    expectRefused(moved(1000000.5), scf(), "scientific_validation", "/structure/atoms/0", QUANTUM, [], "coordinate_range");
  });

  it("limits the screening threshold", () => {
    const screening = (screening_threshold: number) => scf({ integrals: { provider: "dense", screening_threshold } });
    for (const value of [-1e-12, 1.01e-8, 1e-6, 0.1]) {
      expectRefused(h2(), screening(value), "scientific_validation", "/integrals/screening_threshold", QUANTUM);
    }
    expectAccepted(h2(), screening(0), QUANTUM);
    expectAccepted(h2(), screening(1e-8), QUANTUM);
  });

  it("rule Q8", () => {
    for (const shape of [[0, 8, 8], [8, 129, 8]]) {
      expectRefused(h2(), field({ grid: { ...grid, shape } }), "scientific_validation", "/grid/shape", QUANTUM, [scfRun()]);
    }
    const flat = { ...grid, axes: [[1, 0, 0], [0, 1, 0], [1, 1, 0]] };
    expectRefused(h2(), field({ grid: flat }), "scientific_validation", "/grid/axes", QUANTUM, [scfRun()]);
    expectAccepted(h2(), field({ grid: { ...grid, shape: [1, 128, 8] } }), QUANTUM, [scfRun()]);
  });

  it("rule Q9", () => {
    for (const orbital_index of [-1, 2]) {
      expectRefused(h2(), field({ orbital_index }), "scientific_validation", "/orbital_index", QUANTUM, [scfRun()]);
    }
    expectRefused(h2(), field({ orbital_index: 0.5 }), "validation", "/orbital_index", QUANTUM, [scfRun()]);
    expectAccepted(h2(), field({ orbital_index: 1 }), QUANTUM, [scfRun()]);
  });

  it("rule Q10", () => {
    expectRefused(h2(1.5), field(), "scientific_validation", "/inputs", QUANTUM, [scfRun()]);
    const other: EditionCaps = { ...QUANTUM, basisSets: [{ ...BASIS, sha256: "c".repeat(64) }] };
    expectRefused(h2(), field(), "scientific_validation", "/inputs", other, [scfRun()]);
    expectAccepted(h2(), field(), QUANTUM, [scfRun()]);
  });
});

it("refuses a basis with more than its name, too many atoms and too much output, each by name", () => {
  expectRefused(h2(), scf({ basis: { name: "test", extra: 1 } }), "validation", "/basis", QUANTUM, [], "additionalProperties");
  expectRefused(box(32769), md(), "scientific_validation", null, MATERIALS, [], "budget_exceeded");
  // 32000 atoms at 2000 kept frames is 2.5 GiB of output, while the run itself fits its budget.
  const long = md({ sampler: { kind: "nve", dt: 0.002, steps: 2000 }, sampling: { ...common.sampling, trajectory_stride: 1 },
    execution: { ...common.execution, memory_budget_mib: 4096 } });
  const got = validateRecipe(lattice(20, 0.8442), long, MATERIALS, []);
  expect(got).toMatchObject({ ok: false, error: { message: "the run would write more than 2 GiB" } });
}, 60_000);

it("does not turn its own fault into a refusal", () => {
  const broken = { ...QUANTUM, basisSets: null } as unknown as EditionCaps;
  expect(() => validateRecipe(h2(), scf(), broken, [])).toThrow(TypeError);
});
