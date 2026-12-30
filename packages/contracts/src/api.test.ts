import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Ajv2020 } from "ajv/dist/2020.js";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { API_PREFIX, ROUTES } from "./api.ts";
import { validateContract, type ContractName } from "./validate.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const json = (file: string): unknown => JSON.parse(readFileSync(join(root, file), "utf8"));
const openapi = parse(readFileSync(join(root, "openapi.yaml"), "utf8")) as {
  $id: string;
  paths: Record<string, Record<string, { responses: Record<string, unknown> }>>;
};

const REQUESTS: ContractName[] = [
  "create-project", "update-project", "put-draft", "import-options", "create-structure", "recipe-input", "submit-job",
  "comparison-request", "study-request", "export-request", "update-preferences", "diagnostics-request", "live-control", "rerun",
];

const FIXTURES: Readonly<Record<string, string>> = {
  "capabilities": "CapabilitiesResponse",
  "project-list": "ProjectListResponse",
  "project-detail": "ProjectDetail",
  "project-draft": "ProjectDraft",
  "import-preview": "ImportPreview",
  "structure-revision": "StructureRevision",
  "recipe-validation": "RecipeValidation",
  "recipe-revision": "RecipeRevision",
  "job-response": "JobResponse",
  "job-list": "JobListResponse",
  "attempt-running": "AttemptSnapshot",
  "attempt-succeeded": "AttemptSnapshot",
  "attempt-nonconverged": "AttemptSnapshot",
  "attempt-cancelled": "AttemptSnapshot",
  "stream-events": "StreamEvent", // an array of them
  "artifact-list-md": "ArtifactListResponse",
  "artifact-list-relax": "ArtifactListResponse",
  "comparison": "ComparisonResponse",
  "problem-comparison": "Problem",
  "study": "StudyResponse",
  "export": "ExportResponse",
  "preferences": "PreferencesResponse",
  "diagnostics": "DiagnosticsBundle",
  "health": "HealthResponse",
  "live-control": "LiveControlState",
};

function component(name: string) {
  const ajv = new Ajv2020({ strict: false, discriminator: true });
  for (const file of readdirSync(join(root, "schemas"))) ajv.addSchema(json(`schemas/${file}`) as object);
  ajv.addSchema(openapi);
  const validate = ajv.getSchema(`${openapi.$id}#/components/schemas/${name}`);
  if (validate === undefined) throw new Error(`no component ${name}`);
  return validate;
}

test("openapi paths equal ROUTES", () => {
  const documented = Object.entries(openapi.paths).flatMap(([path, operations]) =>
    Object.entries(operations).map(([method, { responses }]) => {
      const success = Object.keys(responses).map(Number).filter((status) => status < 300);
      const route = path.slice(API_PREFIX.length).replace(/\{(\w+)\}/g, ":$1");
      return `${method.toUpperCase()} ${route} ${success.join(",")}`;
    }),
  );
  expect(Object.keys(openapi.paths).every((path) => path.startsWith(`${API_PREFIX}/`))).toBe(true);
  expect(documented.sort()).toEqual(ROUTES.map((r) => `${r.method} ${r.path} ${r.status}`).sort());
});

test("ROUTES has the rows of the plan's table", () => {
  expect(ROUTES).toHaveLength(38);
  expect(new Set(ROUTES.map((r) => `${r.method} ${r.path}`)).size).toBe(38);
});

test("every request schema rejects an extra property", () => {
  expect(REQUESTS).toHaveLength(14);
  for (const name of REQUESTS) {
    const body = json(`fixtures/valid/${name}/request.json`) as Record<string, unknown>;
    expect(validateContract(name, body), name).toEqual({ ok: true });
    expect(validateContract(name, { ...body, extra: 1 }).ok, name).toBe(false);
  }
});

test("valid and invalid request fixtures", () => {
  for (const name of REQUESTS) {
    for (const kind of ["valid", "invalid"]) {
      const files = readdirSync(join(root, "fixtures", kind, name)).filter((f) => f.endsWith(".json"));
      expect(files.length, `${kind} ${name}`).toBeGreaterThan(0);
      for (const file of files) {
        expect(validateContract(name, json(`fixtures/${kind}/${name}/${file}`)).ok, `${name}/${file}`).toBe(kind === "valid");
      }
    }
  }
});

test("every api fixture matches its openapi component", () => {
  const names = Object.keys(FIXTURES);
  expect(names).toHaveLength(25);
  expect(readdirSync(join(root, "fixtures/api")).sort()).toEqual(names.map((n) => `${n}.json`).sort());
  for (const [file, name] of Object.entries(FIXTURES)) {
    const validate = component(name);
    const value = json(`fixtures/api/${file}.json`);
    const items = file === "stream-events" ? (value as unknown[]) : [value];
    if (file === "stream-events") expect(items).toHaveLength(5);
    for (const item of items) expect(validate(item), `${file}: ${JSON.stringify(validate.errors)}`).toBe(true);
  }
}, 60_000); // compiling the schemas takes seconds when every line is counted

test("a fixture with one extra key is rejected", () => {
  const value = json("fixtures/api/preferences.json") as Record<string, unknown>;
  const validate = component("PreferencesResponse");
  expect(validate(value)).toBe(true);
  expect(validate({ ...value, extra: 1 })).toBe(false);
});

test("drift is detected", () => {
  const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");
  const dir = mkdtempSync(join(tmpdir(), "drift-"));
  const files = ["src/api.ts", "src/testdata/api.types.ts", "generated/openapi.ts", "generated/types.ts"];
  const compile = () =>
    spawnSync(process.execPath, [
      tsc, "--noEmit", "--strict", "--skipLibCheck", "--target", "es2023", "--module", "esnext",
      "--moduleResolution", "bundler", "--allowImportingTsExtensions", join(dir, "src/testdata/api.types.ts"),
    ], { encoding: "utf8" });
  try {
    mkdirSync(join(dir, "src/testdata"), { recursive: true });
    mkdirSync(join(dir, "generated"));
    for (const file of files) copyFileSync(join(root, file), join(dir, file));
    const unchanged = compile();
    expect(unchanged.status, unchanged.stdout).toBe(0);
    const api = readFileSync(join(dir, "src/api.ts"), "utf8");
    expect(api).toContain("retentionDays");
    writeFileSync(join(dir, "src/api.ts"), api.replace("retentionDays", "keptDays"));
    const drifted = compile();
    expect(drifted.status).not.toBe(0);
    expect(drifted.stdout).toContain("api.types.ts");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 60_000);
