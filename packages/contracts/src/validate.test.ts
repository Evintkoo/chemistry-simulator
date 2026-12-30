import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { constants, validateContract, type ContractName } from "./validate.ts";

const path = (relative: string): string => fileURLToPath(new URL(`../${relative}`, import.meta.url));
const json = (relative: string): unknown => JSON.parse(readFileSync(path(relative), "utf8"));

const CONTRACTS: ContractName[] = [
  "config", "structure-materials", "structure-quantum", "protocol", "bsar-header", "manifest", "probe-config",
  "create-project", "update-project", "put-draft", "import-options", "create-structure", "recipe-input", "submit-job",
  "comparison-request", "study-request", "export-request", "update-preferences", "diagnostics-request", "live-control", "rerun",
];

function fixtures(kind: "valid" | "invalid"): { contract: ContractName; file: string }[] {
  return CONTRACTS.flatMap((contract) => {
    const dir = `fixtures/${kind}/${contract}`;
    if (!existsSync(path(dir))) return [];
    return readdirSync(path(dir)).filter((f) => f.endsWith(".json")).map((f) => ({ contract, file: `${dir}/${f}` }));
  });
}

test("every schema has a valid and an invalid fixture", () => {
  const schemas = readdirSync(path("schemas")).map((f) => f.replace(/^api-/, "").replace(".schema.json", ""));
  expect(schemas.sort()).toEqual([...CONTRACTS].sort());
  for (const kind of ["valid", "invalid"] as const) {
    expect(new Set(fixtures(kind).map((f) => f.contract)).size).toBe(21);
  }
});

test("valid fixtures pass", () => {
  const all = fixtures("valid");
  expect(all.length).toBeGreaterThanOrEqual(19);
  for (const { contract, file } of all) expect(validateContract(contract, json(file)), file).toEqual({ ok: true });
});

test("invalid fixtures fail at the expected path", () => {
  const all = fixtures("invalid");
  expect(all.length).toBeGreaterThanOrEqual(34);
  for (const { contract, file } of all) {
    const expected = readFileSync(path(file.replace(/\.json$/, ".expect")), "utf8").trimEnd();
    const result = validateContract(contract, json(file));
    expect(result.ok, file).toBe(false);
    if (!result.ok) expect(result.issues.map((issue) => issue.path), file).toContain(expected);
  }
});

test("the request estimate cases are valid configs", () => {
  const { cases } = json("fixtures/estimate/materials.json") as { cases: { name: string; config: unknown }[] };
  expect(cases.map((c) => c.name)).toEqual(["md-verlet", "md-direct", "mc", "relax", "analyze-rdf", "analyze-msd"]);
  for (const c of cases) expect(validateContract("config", c.config), c.name).toEqual({ ok: true });
});

test("a huge malformed array is refused with few issues", () => {
  const bad = new Array<number>(200_000).fill(1);
  const cases: [ContractName, unknown][] = [
    ["export-request", { attemptIds: bad }],
    ["diagnostics-request", { attemptIds: bad }],
    ["comparison-request", { attemptIds: bad, allowModelDifference: false }],
    ["recipe-input", { structureId: "s1", action: "md", seed: 1, parameters: {}, inputs: bad }],
    ["study-request", { projectId: "p", recipeId: "r", kind: "bond_scan", distancesBohr: bad.map(String) }],
    ["structure-quantum", { schema: "structure.quantum/1", atoms: bad, charge: 0, multiplicity: 1 }],
  ];
  expect(cases).toHaveLength(6);
  for (const [name, body] of cases) {
    const result = validateContract(name, body);
    expect(result.ok, name).toBe(false);
    if (!result.ok) expect(result.issues.length, name).toBeLessThanOrEqual(5);
  }
});

test("every array of a request body has a maximum length", () => {
  let arrays = 0;
  const walk = (node: unknown, where: string): void => {
    if (typeof node !== "object" || node === null) return;
    const schema = node as Record<string, unknown>;
    if (schema.type === "array") {
      arrays += 1;
      expect(schema.maxItems, where).toBeTypeOf("number");
    }
    for (const [key, value] of Object.entries(schema)) walk(value, `${where}/${key}`);
  };
  const bodies = readdirSync(path("schemas")).filter((f) => f.startsWith("api-") || f.startsWith("structure-"));
  expect(bodies).toHaveLength(16);
  for (const f of bodies) walk(json(`schemas/${f}`), f);
  expect(arrays).toBeGreaterThan(15);
});

test("non-finite numbers are refused and nothing is coerced", () => {
  const header = { name: "a", dtype: "f64", shape: [1], units: "u", payload_bytes: 8 };
  expect(validateContract("bsar-header", header)).toEqual({ ok: true });
  expect(validateContract("bsar-header", { ...header, payload_bytes: "8" }).ok).toBe(false);
  const probe = json("fixtures/valid/probe-config/bounds.json") as { model: Record<string, unknown> };
  expect(validateContract("probe-config", { ...probe, model: { ...probe.model, sigma: Number.NaN } }).ok).toBe(false);
});

// Maps the program allows to be open: typed (params, values, summary) or opaque editor state and parameters.
const OPEN: Readonly<Record<string, readonly string[]>> = {
  "api-put-draft": ["structure", "recipe"],
  "api-recipe-input": ["parameters"],
};
const CONDITIONS = ["if", "then", "else", "allOf", "contains"];

test("every object schema closes additionalProperties", () => {
  let objects = 0;
  const walk = (node: unknown, file: string, name: string): void => {
    if (typeof node !== "object" || node === null) return;
    const schema = node as Record<string, unknown>;
    const isObject = [schema.type].flat().includes("object") && schema.discriminator === undefined;
    if (isObject && !["params", "values", "summary", ...(OPEN[file] ?? [])].includes(name)) {
      objects += 1;
      expect(schema.additionalProperties, `${file}: ${name}`).toBe(false);
    }
    for (const [key, value] of Object.entries(schema)) {
      if (!CONDITIONS.includes(key)) walk(value, file, key);
    }
  };
  for (const f of readdirSync(path("schemas"))) walk(json(`schemas/${f}`), f.replace(".schema.json", ""), "root");
  expect(objects).toBeGreaterThan(40);
});

test("constants match D18", () => {
  expect(constants.bohr_in_angstrom).toBe(0.529177210903);
  const listing = readFileSync(path("fixtures/reference/codata-2018.txt"), "utf8");
  const hartree = /^Hartree energy {2,}(.*?) {2,}/m.exec(listing)?.[1]?.replace(/[ .]*\.\.\.| /g, "");
  expect(constants.hartree_in_joule).toBe(Number(hartree));
});

test("validator bundle has no runtime code generation", () => {
  const bundle = readFileSync(path("generated/validators.js"), "utf8");
  expect(bundle.length).toBeGreaterThan(1000);
  expect(bundle).not.toMatch(/\beval\s*\(/);
  expect(bundle).not.toMatch(/\bFunction\s*\(/);
});
