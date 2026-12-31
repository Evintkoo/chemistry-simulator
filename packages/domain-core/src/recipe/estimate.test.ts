import { expect, it } from "vitest";
import cases from "../../../contracts/fixtures/estimate/materials.json";
import { estimateBytes, estimateResources } from "./estimate.ts";
import { box, common, grid, h2, lattice, MATERIALS, QUANTUM, relax, request, SAMPLERS, scfParameters, mc, md, BASIS } from "./fixtures.ts";
import { buildConfig } from "./compose.ts";
import type { AnyConfig } from "./types.ts";
import { validateRecipe } from "./validate.ts";

const config = (s: Parameters<typeof buildConfig>[0], input: Parameters<typeof buildConfig>[1]) =>
  buildConfig(s, input, s.schema === "structure.quantum/1" ? BASIS : null, []) as unknown as AnyConfig;
const output = (input: ReturnType<typeof md>) => estimateBytes(config(lattice(4, 0.8442), input)).outputBytes;

it("matches the hand-worked memory cases of the contract fixture", () => {
  expect(cases.cases).toHaveLength(6);
  for (const c of cases.cases) {
    const inputBytes = "input_bytes" in c ? (c.input_bytes as number) : 0;
    expect(estimateBytes(c.config as unknown as AnyConfig, inputBytes).memoryBytes, c.name).toBe(c.expected_memory_bytes);
  }
});

it("estimate_output of materials runs", () => {
  expect(output(md())).toBe(9592340); // 101 frames x 256 atoms x 4 bytes of speeds included
  expect(output(mc({ sampler: { ...SAMPLERS.mc, moves: 1000 } }))).toBe(8543916);
  expect(output(relax())).toBe(8426752);
  expect(output(request("analyze", { ...common, definition: { kind: "rdf", bins: 10, r_max: 2 } }))).toBe(8388608);
});

it("estimates quantum memory and output", () => {
  const bytes = (provider: string, action: "scf" | "field" = "scf") => estimateBytes(config(h2(), request(action, {
    ...scfParameters, integrals: { provider, screening_threshold: 0 }, ...(action === "field" ? { grid: { ...grid, shape: [64, 64, 64] } } : {}),
  })));
  expect(bytes("packed")).toEqual({ memoryBytes: 67109808, outputBytes: 8388736, aoCount: 2 });
  expect(bytes("dense").memoryBytes).toBe(67109888);
  expect(bytes("direct").memoryBytes).toBe(67109760);
  expect(bytes("direct", "field")).toEqual({ memoryBytes: 69206912, outputBytes: 10485888, aoCount: 2 });
  const wide = { ...config(h2(), request("scf", { ...scfParameters, integrals: { provider: "dense" } })) };
  wide.basis = { ...BASIS, shells: Array.from({ length: 32 }, () => ({ z: 1, l: 0, exponents: [1], coefficients: [1] })) };
  expect(estimateBytes(wide).memoryBytes - 64 * 1048576 - 8 * 64 * 64 * 28).toBe(134217728);
});

it("reports whole MiB and the wall limit", () => {
  for (const [s, input, caps, ao] of [
    [box(), md(), MATERIALS, null],
    [h2(), request("scf", scfParameters), QUANTUM, 2],
  ] as const) {
    const got = validateRecipe(s, input, caps, []);
    if (!got.ok) throw new Error(got.error.message);
    const estimate = estimateResources(got.value);
    expect(estimate).toMatchObject({ wallLimitS: 3600, aoCount: ao });
    expect(estimate.memoryMib).toBe(Math.ceil(estimateBytes(got.value.config as unknown as AnyConfig).memoryBytes / 1048576));
  }
});
