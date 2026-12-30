// Energies from PySCF, run in plan 03's harness image without a network. Nothing here shares code with the engine.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const repo = fileURLToPath(new URL("../../../../", import.meta.url));

export type PyscfCase = { name: string; basis: string; charge: number; atoms: { z: number; xyz_bohr: number[] }[] };

export async function pyscfEnergies(cases: PyscfCase[]): Promise<{ name: string; e_total: number; converged: boolean }[]> {
  const image = (await run("docker", ["build", "--quiet", "--platform", "linux/amd64", join(repo, "reference/pyscf")])).stdout.trim();
  const dir = await mkdtemp(join(tmpdir(), "pyscf-"));
  try {
    const listed = await Promise.all(cases.map(async (c) => ({
      ...c,
      basis_sha256: createHash("sha256").update(await readFile(join(repo, `packages/domain-core/data/bse/${c.basis}.json`))).digest("hex"),
    })));
    await writeFile(join(dir, "cases.json"), JSON.stringify(listed));
    await run("docker", ["run", "--rm", "--network=none", "--platform", "linux/amd64", "-v", `${repo}:/repo:ro`, "-v", `${dir}:/io`, image,
      "python", "reference/pyscf/run.py", "--cases", "/io/cases.json", "--out", "/io/curve.json"]);
    return JSON.parse(await readFile(join(dir, "curve.json"), "utf8")).points;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
