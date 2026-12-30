// Reference rows measured on the running engine binary against plan 03's PySCF fixtures.
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReferenceRow } from "../../../../packages/contracts/src/api.ts";
import { engineExec, setReferences, stack } from "../../../integration/helpers/stack.ts";

const repo = fileURLToPath(new URL("../../../../", import.meta.url));
const CASES = ["h2-sto3g", "h2o-sto3g"];
const TOLERANCE = 1e-7;

async function engineDigest(): Promise<string> {
  const arch = /^BSTUDIO_ARCH=(\w+)$/m.exec(await stack("env", "--plan", "08"))?.[1];
  if (!arch) throw new Error("stack.py env gives no BSTUDIO_ARCH");
  return `sha256:${createHash("sha256").update(await readFile(join(repo, `dist/bin/linux-${arch}/bqchem`))).digest("hex")}`;
}

/** `alter` names a case whose expected energy is moved by 1e-6, so that its row fails. */
export async function referenceRows(o: { alter?: string }): Promise<ReferenceRow[]> {
  const digest = await engineDigest();
  const dir = await mkdtemp(join(tmpdir(), "refs-"));
  try {
    const rows: ReferenceRow[] = [];
    for (const name of CASES) {
      // A missing fixture throws here.
      const fixture = JSON.parse(await readFile(join(repo, `fixtures/reference/quantum/pyscf/${name}.json`), "utf8")) as
        { pyscf_version: string; input_sha256: string; e_total: number };
      const manifest = join(dir, `${name}.json`);
      const run = await engineExec(["bqchem", "energy", "--config", "config.json", "--out", "run"], {
        put: { "config.json": join(repo, `fixtures/analytic/quantum/${name}.json`) },
        get: { "run/manifest.json": manifest },
      });
      if (run.code !== 0) throw new Error(`bqchem energy ${name} exited ${run.code}: ${run.stdout}`);
      const measured = JSON.parse(await readFile(manifest, "utf8")).summary.e_total.value as number;
      const expected = fixture.e_total + (o.alter === name ? 1e-6 : 0);
      const error = Math.abs(measured - expected);
      rows.push({
        gate: "Q-G07", datasetVersion: `pyscf-${fixture.pyscf_version}/${name}`, measured: error, tolerance: TOLERANCE,
        status: error <= TOLERANCE ? "pass" : "fail", inputSha256: fixture.input_sha256, engineDigest: digest,
        citation: "PySCF restricted Hartree-Fock, same nuclei and basis",
      });
    }
    return rows;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function loadReferences(rows: readonly ReferenceRow[]): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "refs-"));
  try {
    const file = join(dir, "references.json");
    await writeFile(file, JSON.stringify(rows));
    await setReferences(file);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
