// Turns the lines of a real `bmat verify --json` run into the rows the server loads (program C6). Test use only:
// the shipped file is made by plan 09's release_references.py.
import type { ReferenceRow } from "@bstudio/contracts";

type VerifyLine = {
  gate: string;
  case: string;
  status: ReferenceRow["status"] | "not_applicable";
  measured: number | null;
  tolerance: number | null;
  input_sha256: string;
  reference_version: string;
  workerDigests: { bmat: string };
};

export function referenceRows(verifyStdout: string): ReferenceRow[] {
  const rows = verifyStdout.split("\n").filter((line) => line.startsWith("{")).map((line) => JSON.parse(line) as VerifyLine)
    .flatMap((line): ReferenceRow[] => {
      if (line.status === "not_applicable") return [];
      if (line.tolerance === null) throw new Error(`${line.gate}: a row without a tolerance`);
      return [{
        gate: line.gate, datasetVersion: `${line.reference_version}/${line.case}`, measured: line.measured, tolerance: line.tolerance,
        status: line.status, inputSha256: line.input_sha256, engineDigest: line.workerDigests.bmat, citation: line.reference_version,
      }];
    });
  if (rows.length === 0) throw new Error("the verification printed no rows");
  return rows;
}
