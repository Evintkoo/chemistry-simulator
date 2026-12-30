// Shared by the quantum specs. Raw values come from the database and the volume through plan 06's independent reader,
// never from the code under test.
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect, type Locator, type Page } from "@playwright/test";
import { api, newProject, read, stored, submit } from "../../../integration/helpers/api.ts";
import { baseUrl, stack } from "../../../integration/helpers/stack.ts";

export type QcRaw = {
  basis: string; energyTol: string; rmsTol: string; residualTol: string; maxIterations: string; damping: string; screening: string;
  overlapThreshold: string; memoryMib: string; seed: string; diis: boolean; provider: "dense" | "packed" | "direct";
};

/** The H2 starter's settings (decision Q2), written out here so that a changed default cannot pass unnoticed. */
export const DEFAULT_RAW: QcRaw = {
  basis: "sto-3g", energyTol: "1e-10", rmsTol: "1e-8", residualTol: "1e-8", maxIterations: "100", damping: "0", screening: "0",
  overlapThreshold: "1e-8", memoryMib: "1024", seed: "1", diis: false, provider: "dense",
};

export const example = (name: string): string => readFileSync(new URL(`../../../../examples/quantum/${name}`, import.meta.url), "utf8");

export const sha256 = (data: string | Uint8Array): string => createHash("sha256").update(data).digest("hex");

function good<T>(reply: { ok: true; value: T } | { ok: false; error: { code: string; message: string } }): T {
  if (!reply.ok) throw new Error(`${reply.error.code}: ${reply.error.message}`);
  return reply.value;
}

export async function seedMolecule(xyzText: string, units: "angstrom" | "bohr", charge = 0, multiplicity = 1) {
  const projectId = (await newProject("quantum")).id;
  const options = { format: "molecule_xyz" as const, units, charge, multiplicity };
  const preview = good(await api().importStructure(projectId, { file: new Blob([xyzText]), options }));
  const revision = good(await api().createStructure(projectId, { source: "import", importId: preview.importId, options, parentId: null }));
  return { projectId, structureId: revision.id };
}

export function scfParameters(raw: QcRaw): Record<string, unknown> {
  return {
    basis: { name: raw.basis },
    method: "rhf",
    scf: {
      guess: "core", energy_tol_hartree: Number(raw.energyTol), density_rms_tol: Number(raw.rmsTol),
      residual_tol: Number(raw.residualTol), max_iterations: Number(raw.maxIterations), damping: Number(raw.damping), diis: raw.diis,
    },
    integrals: { provider: raw.provider, screening_threshold: Number(raw.screening) },
    algebra: { backend: "pure", overlap_eigenvalue_threshold: Number(raw.overlapThreshold) },
    execution: { backend: "scalar", threads: 1, memory_budget_mib: Number(raw.memoryMib) },
  };
}

export async function submitScf(structureId: string, projectId: string, over: Partial<QcRaw> = {}): Promise<string> {
  const value = { ...DEFAULT_RAW, ...over };
  const job = await submit(projectId, { structureId, action: "scf", seed: Number(value.seed), inputs: [], parameters: scfParameters(value) });
  return job.attempt.id;
}

const UUID = /^[0-9a-f-]{36}$/i;
const quoted = (id: string): string => {
  if (!UUID.test(id)) throw new Error(`not an id: ${id}`);
  return `'${id}'`;
};
const sql = async (query: string): Promise<string> => (await stack("sql", query)).trim();

async function withStored<T>(attemptId: string, use: (dir: string) => T): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), "quantum-"));
  try {
    await stored(attemptId, dir);
    return use(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const ARRAYS = { f64: Float64Array, f32: Float32Array, u32: Uint32Array, i32: Int32Array };

export const raw = {
  // The stored config is read as it lies; specs reach into it by name.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async config(attemptId: string): Promise<Record<string, any>> {
    return JSON.parse(await sql(
      "select convert_from(r.config,'UTF8') from app.recipe_revisions r join app.jobs j on j.recipe_id=r.id " +
        `join app.attempts a on a.job_id=j.id where a.id=${quoted(attemptId)}`,
    ));
  },
  async jobs(projectId: string): Promise<{ count: number; states: string[] }> {
    const id = quoted(projectId);
    const count = Number(await sql(`select count(*) from app.jobs where project_id=${id}`));
    const states = await sql(`select a.state from app.attempts a join app.jobs j on j.id=a.job_id where j.project_id=${id} order by a.created_at, a.id`);
    return { count, states: states === "" ? [] : states.split("\n") };
  },
  original: (revisionId: string): Promise<string> =>
    sql(`select original_sha256 from app.structure_revisions where id=${quoted(revisionId)}`),
  summary: (attemptId: string): Promise<Record<string, { value: number; units: string }>> =>
    withStored(attemptId, (dir) => JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")).summary),
  rows: (attemptId: string, artifact: string, offset = 0, count?: number) =>
    withStored(attemptId, (dir) => {
      const { header, payload } = read(join(dir, artifact));
      const { dtype, shape } = header as { dtype: keyof typeof ARRAYS; shape: number[] };
      // A copy, so that the view starts at an aligned offset.
      const all = new ARRAYS[dtype](Uint8Array.from(payload).buffer);
      const width = all.length / shape[0]!;
      return all.slice(offset * width, (offset + (count ?? shape[0]! - offset)) * width);
    }),
  async corrupt(attemptId: string, artifact: string): Promise<void> {
    if (!/^[A-Za-z0-9_.-]+$/.test(artifact)) throw new Error(`not an artifact name: ${artifact}`);
    const digest = await sql(`select sha256 from app.artifacts where attempt_id=${quoted(attemptId)} and name='${artifact}'`);
    await stack("corrupt", digest);
  },
};

const VALIDITY = /Accepted|Partial|Invalid|Not converged|Not available/;

/**
 * The full-precision number of an element with `data-value`. Its `data-unit` and a validity word must be visible in
 * the same table row or panel; a value without them fails.
 */
export async function shown(locator: Locator): Promise<number> {
  const value = await locator.getAttribute("data-value");
  const unit = await locator.getAttribute("data-unit");
  expect(value, "data-value").not.toBeNull();
  expect(unit, "data-unit").not.toBeNull();
  const panel = locator.locator("xpath=ancestor-or-self::*[self::tr or self::section or self::figure or @data-panel][1]");
  const table = locator.locator("xpath=ancestor::*[self::table or self::section or self::figure or @data-panel][last()]");
  const text = `${await panel.innerText()} ${await table.innerText()}`;
  if (unit !== "1") expect(text).toContain(unit!);
  expect(text).toMatch(VALIDITY);
  return Number(value);
}

export async function noText(page: Page, pattern: RegExp): Promise<void> {
  const main = page.getByRole("main");
  expect(await main.innerText()).not.toMatch(pattern);
  const labels = await main.locator("[aria-label], [title]").evaluateAll((elements) =>
    elements.map((e) => `${e.getAttribute("aria-label") ?? ""} ${e.getAttribute("title") ?? ""}`).join("\n"));
  expect(labels).not.toMatch(pattern);
}

/** A second Chromium without WebGL, for the scenarios that must also work in two dimensions. */
export async function webglOff(): Promise<{ page: Page; close(): Promise<void> }> {
  const browser = await chromium.launch({ args: ["--disable-webgl", "--disable-webgl2"] });
  return { page: await browser.newPage({ baseURL: baseUrl }), close: () => browser.close() };
}
