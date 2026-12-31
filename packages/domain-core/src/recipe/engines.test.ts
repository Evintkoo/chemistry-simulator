// The same bad configs through validateRecipe and through the built engines, so the two cannot drift
// apart. Needs the binaries (`python3 tools/build.py`); a missing one fails the test.
import type { BasisCatalog, CanonicalStructure, RecipeInput } from "@bstudio/contracts";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it } from "vitest";
import catalog from "../../data/basis-catalog.json";
import { canonicalize } from "../base/index.ts";
import type { Json } from "../base/index.ts";
import { RESERVED_KEYS } from "./compose.ts";
import { box, common, grid, h2, md, mc, relax, request, scfParameters } from "./fixtures.ts";
import { validateRecipe } from "./validate.ts";
import type { EditionCaps, InputRun } from "./validate.ts";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const arch = process.arch === "x64" ? "amd64" : process.arch;
const bin = join(root, "dist/bin", `${process.platform === "darwin" ? "macos" : "linux"}-${arch}`);

// The table edits configs field by field.
// deno-lint-ignore no-explicit-any
type Config = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Edit = (config: Config) => void;

const sto3g = (catalog as unknown as BasisCatalog).entries.find((e) => e.name.toLowerCase() === "sto-3g")!;
const caps: EditionCaps = { actions: ["md", "mc", "relax", "analyze", "scf", "field"], basisSets: [sto3g] };
const scfRequest = request("scf", { ...scfParameters, basis: { name: sto3g.name } });

function composed(s: CanonicalStructure, input: RecipeInput, runs: InputRun[] = []): Config {
  const got = validateRecipe(s, input, caps, runs);
  if (!got.ok) throw new Error(`${got.error.message} ${JSON.stringify(got.error.issues)}`);
  return structuredClone(got.value.config);
}

let dir: string;
let configs: Record<"md" | "mc" | "relax" | "rdf" | "scf" | "field", Config>;
let runs: InputRun[];
let files = 0;

function write(config: Config): string {
  const text = canonicalize(config as Json);
  if (!text.ok) throw new Error(text.error.message);
  const path = join(dir, `config-${files++}.json`);
  writeFileSync(path, text.value);
  return path;
}

function engine(name: "bmat" | "bqchem", args: string[]): { status: number | null; code: string | null } {
  const got = spawnSync(join(bin, name), args, { encoding: "utf8", timeout: 60_000 });
  if (got.error) throw got.error; // a missing binary
  return { status: got.status, code: /"code":"([a-z_]+)"/.exec(got.stdout + got.stderr)?.[1] ?? null };
}

/** What the engine says to this config: `validate`, and for materials the `estimate` a run starts with. */
function engineSays(config: Config): { status: number | null; code: string | null } {
  const path = write(config);
  if (config.edition === "quantum") return engine("bqchem", ["validate", "--config", path]);
  const validated = engine("bmat", ["validate", "--config", path]);
  return validated.status === 0 ? engine("bmat", ["estimate", "--config", path]) : validated;
}

/** What the server says to the same config, sent as a request. */
function serverSays(config: Config) {
  const reserved: readonly string[] = RESERVED_KEYS;
  const parameters: Config = Object.fromEntries(Object.entries(config).filter(([key]) => !reserved.includes(key)));
  if (parameters.basis) parameters.basis = { name: parameters.basis.name };
  const inputs = config.action === "field" ? ["scf"] : (config.inputs ?? []).map((i: { name: string }) => i.name);
  return validateRecipe(
    config.structure,
    { structureId: "s", action: config.action, seed: config.seed, parameters, inputs: inputs.map((name: string) => ({ name, attemptId: name })) },
    caps,
    runs,
  );
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "engines-"));
  const scf = composed(h2(), scfRequest);
  const run = composed(box(), md());
  runs = [
    { name: "scf", config: scf, sha256: "b".repeat(64) },
    { name: "run", config: run, sha256: "b".repeat(64) },
  ];
  const analyze = request("analyze", { ...common, definition: { kind: "rdf", bins: 10, r_max: 2 } }, [{ name: "run", attemptId: "run" }]);
  const field = request("field", { ...scfRequest.parameters, quantity: "density", orbital_index: 0, grid }, [{ name: "scf", attemptId: "scf" }]);
  configs = {
    md: run, mc: composed(box(), mc()), relax: composed(box(), relax()), rdf: composed(box(), analyze, runs),
    scf, field: composed(h2(), field, runs),
  };
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

it("accepts the unchanged configs on both sides", () => {
  expect(Object.keys(configs)).toHaveLength(6);
  for (const [name, config] of Object.entries(configs)) {
    expect(engineSays(config), name).toEqual({ status: 0, code: null });
    expect(serverSays(config).ok, name).toBe(true);
  }
});

type Row = [string, keyof typeof configs, Edit, engineCode: string, path: string];
const atoms = (change: Edit): Edit => (c) => change(c.structure.atoms);
const set = (path: string, value: unknown): Edit => (c) => {
  const keys = path.split("/").slice(1);
  const last = keys.pop()!;
  keys.reduce((o, key) => o[key], c)[last] = value;
};
const both = (...edits: Edit[]): Edit => (c) => edits.forEach((edit) => edit(c));

const ROWS: Row[] = [
  ["md with no steps", "md", both(set("/sampler/steps", 0), set("/sampling/warmup_steps", 0)), "invalid_shape", "/sampler/steps"],
  ["md steps above u32", "md", set("/sampler/steps", 5e9), "budget_exceeded", "/sampler/steps"],
  ["md steps above u32, one frame", "md",
    both(set("/sampler/steps", 2 ** 32), set("/sampling/thermo_stride", 2 ** 32), set("/sampling/trajectory_stride", 2 ** 32)),
    "budget_exceeded", "/sampler/steps"],
  ["mc moves above u32", "mc",
    both(set("/sampler/moves", 2 ** 32), set("/sampling/thermo_stride", 2 ** 32), set("/sampling/trajectory_stride", 2 ** 32)),
    "budget_exceeded", "/sampler/moves"],
  ["huge thermo stride", "md", set("/sampling/thermo_stride", 1e21), "invalid_shape", "/sampling/thermo_stride"],
  ["huge trajectory stride", "md", set("/sampling/trajectory_stride", 1e21), "invalid_shape", "/sampling/trajectory_stride"],
  ["huge warmup of a relaxation", "relax", set("/sampling/warmup_steps", 1e21), "invalid_shape", "/sampling/warmup_steps"],
  ["atom id above u32", "md", atoms((a) => { a.ids[1] = 5e9; }), "invalid_shape", "/structure"],
  ["image above i32", "md", atoms((a) => { a.images[0] = [3e9, 0, 0]; }), "invalid_shape", "/structure"],
  ["position a million cells away", "md", atoms((a) => { a.positions[0] = [1.2e7, 0, 0]; }), "non_finite", "/structure"],
  ["image that wrapping pushes out of i32", "md",
    atoms((a) => { a.positions[0] = [7, 0, 0]; a.images[0] = [2147483647, 0, 0]; }), "non_finite", "/structure"],
  ["md with dt 0", "md", set("/sampler/dt", 0), "invalid_shape", "/sampler/dt"],
  ["md with a stride of 0", "md", set("/sampling/thermo_stride", 0), "invalid_shape", "/sampling/thermo_stride"],
  ["mc with a Verlet list", "mc", set("/neighbors", { kind: "verlet", skin: 0.3 }), "unsupported_model", "/neighbors/kind"],
  ["cutoff above half the box", "md", set("/model/cutoff", 2.8), "invalid_cell", "/model/cutoff"],
  ["rdf beyond half the box", "rdf", set("/definition/r_max", 3.1), "invalid_shape", "/definition/r_max"],
  ["zero energy tolerance", "scf", set("/scf/energy_tol_hartree", 0), "invalid_shape", "/scf/energy_tol_hartree"],
  ["negative density tolerance", "scf", set("/scf/density_rms_tol", -1), "invalid_shape", "/scf/density_rms_tol"],
  ["zero residual tolerance", "scf", set("/scf/residual_tol", 0), "invalid_shape", "/scf/residual_tol"],
  ["zero overlap threshold", "scf", set("/algebra/overlap_eigenvalue_threshold", 0), "invalid_shape",
    "/algebra/overlap_eigenvalue_threshold"],
  ["more electrons than orbitals hold", "scf", set("/structure/charge", -4), "invalid_electronic_state", "/structure/charge"],
  ["charge far below zero", "scf", set("/structure/charge", -200), "invalid_electronic_state", "/structure/charge"],
  ["negative atom id", "scf", set("/structure/atoms/0/id", -1), "invalid_shape", "/structure/atoms"],
  ["damping of 1", "scf", set("/scf/damping", 1), "invalid_shape", "/scf/damping"],
  ["loose screening", "scf", set("/integrals/screening_threshold", 1e-5), "invalid_shape", "/integrals/screening_threshold"],
  ["grid axes whose volume overflows", "field",
    set("/grid/axes", [[1e200, 0, 0], [0, 1e200, 0], [0, 0, 1e200]]), "invalid_shape", "/grid/axes"],
  ["coplanar grid axes", "field", set("/grid/axes", [[1, 0, 0], [0, 1, 0], [1, 1, 0]]), "invalid_shape", "/grid/axes"],
];

it.each(ROWS)("both refuse: %s", (_, base, edit, code, path) => {
  const config = structuredClone(configs[base]);
  edit(config);
  expect(engineSays(config)).toEqual({ status: 1, code });
  const got = serverSays(config);
  expect(got).toMatchObject({
    ok: false,
    error: { code: code === "unsupported_model" ? "unsupported" : "scientific_validation", issues: [{ path }] },
  });
});

// The charge of a field can only be checked against a real scf result.
it("both refuse a field whose charge is not the scf run's", () => {
  const scfOut = join(dir, "scf-out");
  const scfPath = write(configs.scf);
  expect(engine("bqchem", ["energy", "--config", scfPath, "--out", scfOut])).toEqual({ status: 0, code: null });
  expect(readFileSync(join(scfOut, "manifest.json"), "utf8")).toContain('"validity":"accepted"');
  const field = structuredClone(configs.field);
  field.structure.charge = -2;
  const got = engine("bqchem", ["field", "--config", write(field), "--scf", scfOut, "--out", join(dir, "field-out")]);
  expect(got).toEqual({ status: 1, code: "input_integrity" });
  expect(serverSays(field)).toMatchObject({ ok: false, error: { code: "scientific_validation", issues: [{ path: "/inputs" }] } });
});
