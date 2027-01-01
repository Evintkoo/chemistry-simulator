// Shared by the materials specs. Raw values come from the database and the volume through plan 06's independent
// reader, never from the artifact API or the code under test.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Locator, type Page } from "@playwright/test";
import type { ArrayDtype, AttemptState, CanonicalStructure, ResultManifest, RunConfig } from "@bstudio/contracts";
import { buildLattice } from "@bstudio/domain-core/structure";
import { api, read, stored, unwrap } from "../../integration/helpers/api.ts";
import { ROOT, stack } from "../../integration/helpers/stack.ts";

type Lattice = { kind: "sc" | "bcc" | "fcc"; cells: [number, number, number]; density: number };

/** A new materials project with one committed lattice; the project id. */
export async function seedStructure(pid: string, lattice: Lattice = { kind: "fcc", cells: [4, 4, 4], density: 0.8 }): Promise<string> {
  const built = buildLattice(lattice);
  if (!built.ok) throw new Error(built.error.message);
  const revision = await unwrap(api().createStructure(pid, { source: "inline", structure: built.value, parentId: null }));
  return revision.id;
}

/** Runs oracle.py; `args` are the function name and then one JSON text per argument. */
export async function oracle<T>(...args: string[]): Promise<T> {
  const script = fileURLToPath(new URL("oracle.py", import.meta.url));
  const out = execFileSync("uv", ["run", "--frozen", "--project", ROOT, "python", "-I", script], {
    encoding: "utf-8", input: JSON.stringify(args), maxBuffer: 1024 ** 3,
  });
  return JSON.parse(out) as T;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const quoted = (id: string): string => {
  if (!UUID.test(id)) throw new Error(`not an id: ${id}`);
  return `'${id}'`;
};
const sql = async (query: string): Promise<string> => (await stack("sql", query)).trim();

async function withStored<T>(attemptId: string, use: (dir: string) => T): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), "materials-"));
  try {
    await stored(attemptId, dir);
    return use(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const ARRAYS = { f64: Float64Array, f32: Float32Array, u32: Uint32Array, i32: Int32Array };

const manifest = (aid: string): Promise<ResultManifest> =>
  withStored(aid, (dir) => JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as ResultManifest);

export const raw = {
  manifest,
  summary: async (aid: string): Promise<ResultManifest["summary"]> => (await manifest(aid)).summary,
  /** `count` rows of a `.bsar` file from row `offset`, flattened. */
  rows: (aid: string, artifact: string, offset = 0, count?: number): Promise<{ dtype: ArrayDtype; shape: number[]; values: number[] }> =>
    withStored(aid, (dir) => {
      const { header, payload } = read(join(dir, artifact));
      const { dtype, shape } = header as { dtype: ArrayDtype; shape: number[] };
      const all = new ARRAYS[dtype](Uint8Array.from(payload).buffer);
      const width = shape.slice(1).reduce((a, b) => a * b, 1);
      const rows = count ?? shape[0]! - offset;
      return { dtype, shape, values: Array.from(all.slice(offset * width, (offset + rows) * width)) };
    }),
  async config(aid: string): Promise<RunConfig> {
    return JSON.parse(await sql(
      "select convert_from(r.config,'UTF8') from app.recipe_revisions r join app.jobs j on j.recipe_id=r.id " +
        `join app.attempts a on a.job_id=j.id where a.id=${quoted(aid)}`,
    )) as RunConfig;
  },
  async structure(revisionId: string): Promise<CanonicalStructure> {
    return JSON.parse(await sql(
      `select convert_from(canonical,'UTF8') from app.structure_revisions where id=${quoted(revisionId)}`,
    )) as CanonicalStructure;
  },
  async jobs(pid: string): Promise<{ jobs: number; attempts: { id: string; state: AttemptState; configSha256: string }[] }> {
    const id = quoted(pid);
    const jobs = Number(await sql(`select count(*) from app.jobs where project_id=${id}`));
    const attempts = await sql(
      "select a.id, a.state, r.config_sha256 from app.attempts a join app.jobs j on j.id=a.job_id " +
        `join app.recipe_revisions r on r.id=j.recipe_id where j.project_id=${id} order by a.created_at, a.id`,
    );
    return {
      jobs,
      attempts: attempts === "" ? [] : attempts.split("\n").map((line) => {
        const [aid, state, configSha256] = line.split("|") as [string, AttemptState, string];
        return { id: aid, state, configSha256 };
      }),
    };
  },
  async corrupt(aid: string, artifact: string): Promise<void> {
    if (!/^[A-Za-z0-9_.-]+$/.test(artifact)) throw new Error(`not an artifact name: ${artifact}`);
    await stack("corrupt", await sql(`select sha256 from app.artifacts where attempt_id=${quoted(aid)} and name='${artifact}'`));
  },
};

const UNIT = /ε|σ|τ|\bmoves\b|\(1\)/;
const VALIDITY = /Accepted|Partial|Invalid|Not converged/;

/**
 * The full-precision number an element shows (`data-value`, or the title of a table cell). Fails unless a unit
 * stands in the element or its column header (a ratio has none), and a validity word in the element or a panel around it.
 */
export async function shown(l: Locator, o: { dimensionless?: boolean } = {}): Promise<number> {
  const found = await l.evaluate((element) => {
    const cell = element.closest("td");
    const header = cell?.closest("table")?.querySelector(`thead th:nth-child(${cell.cellIndex + 1})`)?.textContent ?? "";
    const panels: string[] = [];
    for (let node: Element | null = element; node && node.tagName !== "MAIN"; node = node.parentElement) panels.push(node.textContent ?? "");
    return { raw: element.getAttribute("data-value") ?? element.getAttribute("title"), own: `${element.textContent} ${header}`, panels };
  });
  if (found.raw === null) throw new Error("the element carries no data-value");
  if (!o.dimensionless && !UNIT.test(found.own)) throw new Error(`no unit for ${found.raw}: "${found.own}"`);
  if (!found.panels.some((text) => VALIDITY.test(text))) throw new Error(`no validity label for ${found.raw}`);
  return Number(found.raw);
}

/** Nothing in the main content, its labels or titles matches. */
export async function noText(page: Page, pattern: RegExp): Promise<void> {
  const main = page.getByRole("main");
  await expect(main).toBeVisible();
  const texts = await main.evaluate((element) => [
    (element as HTMLElement).innerText,
    ...Array.from(element.querySelectorAll("[aria-label], [title]"), (n) => `${n.getAttribute("aria-label") ?? ""} ${n.getAttribute("title") ?? ""}`),
  ]);
  for (const text of texts) expect(text).not.toMatch(pattern);
}

export const webglOff: { args: string[] } = { args: ["--disable-webgl", "--disable-webgl2"] };
