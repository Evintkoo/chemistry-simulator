import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { canonicalize } from "../base/index.ts";
import type { Json } from "../base/index.ts";
import { composeRunConfig, encodeRunConfig } from "./compose.ts";
import { box, common, MATERIALS, md, SAMPLERS } from "./fixtures.ts";
import { validateRecipe } from "./validate.ts";

// Program contract C1's example.
const EXAMPLE = {
  schema_version: "1.0", edition: "materials", action: "md", units: "lj_reduced", seed: 123456,
  structure: { schema: "structure.materials/1", cell: [6.84, 6.84, 6.84], species: ["A"], mass: 1.0,
    atoms: { ids: [1], species_index: [0], positions: [[0, 0, 0]], images: [[0, 0, 0]] },
    provenance: { kind: "lattice", params: {}, parent_sha256: null } },
  model: { kind: "lj_12_6", sigma: 1.0, epsilon: 1.0, cutoff: 2.5, cutoff_mode: "force_shift" },
  neighbors: { kind: "verlet", skin: 0.3 }, initial_temperature: 1.2, remove_com: false,
  sampler: { kind: "nve", dt: 0.002, steps: 10000 },
  sampling: { warmup_steps: 2000, thermo_stride: 10, trajectory_stride: 100 },
  execution: { backend: "scalar", threads: 1, memory_budget_mib: 2048 },
};

async function encode(config: Json) {
  const got = await encodeRunConfig(config);
  if (!got.ok) throw new Error(got.error.message);
  return got.value;
}

it("round-trips the C1 example", async () => {
  const { structure, ...rest } = EXAMPLE;
  const { schema_version: _v, edition: _e, action: _a, units: _u, seed, ...parameters } = rest;
  const got = validateRecipe(structure as ReturnType<typeof box>,
    { structureId: "s", action: "md", seed, parameters, inputs: [] }, MATERIALS, []);
  if (!got.ok) throw new Error(got.error.message);
  expect(composeRunConfig(got.value)).toEqual(EXAMPLE);
  const { bytes } = await encode(composeRunConfig(got.value));
  expect(JSON.parse(new TextDecoder().decode(bytes))).toEqual(EXAMPLE);
});

it("gives the same hash for any key order and another for another value", async () => {
  const got = validateRecipe(box(), md(), MATERIALS, []);
  if (!got.ok) throw new Error(got.error.message);
  const config = composeRunConfig(got.value) as Record<string, Json>;
  const reversed = Object.fromEntries(Object.entries(config).reverse());
  const first = await encode(config);
  expect((await encode(reversed)).sha256).toBe(first.sha256);
  expect((await encode({ ...config, seed: 1 })).sha256).not.toBe(first.sha256);
  const text = canonicalize({ ...common, sampler: SAMPLERS.md });
  expect(text.ok).toBe(true);
});

it("refuses a config that is not JSON", async () => {
  expect(await encodeRunConfig({ x: Number.NaN })).toMatchObject({ ok: false, error: { code: "validation" } });
});

it("bundles for a browser with no Node or Deno import", async () => {
  const result = await build({
    entryPoints: [fileURLToPath(new URL("./index.ts", import.meta.url))],
    bundle: true, platform: "browser", format: "esm", write: false, logLevel: "silent",
  });
  expect(result.errors).toEqual([]);
  expect(result.outputFiles[0].text).not.toMatch(/from "node:|\bDeno\./);
}, 30000);
