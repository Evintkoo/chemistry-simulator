// One row per gate from the results of one run. A gate with no test, or with a test that did not pass, fails.
export type Row = {
  gate: string; status: "pass" | "fail"; tests: string[]; observed: Record<string, unknown>; target: string; commit: string;
  workerDigests: { bqchem: string }; arch: "arm64" | "amd64";
};
export type Result = { title: string; status: "passed" | "failed" | "skipped" | "timedOut" | "interrupted"; observed: Record<string, unknown> };

const TARGETS: Record<string, string> = {
  "Q-A17": "field values within 1e-6 scaled of PySCF; integral within 1% of the electron count",
  "Q-A18": "surfaces within one grid spacing of the field's bounding box; an isovalue change creates no job",
  "Q-A19": "E_total = E_elec + E_nn within 1e-10; final residual below 1e-8",
  "Q-A20": "each scan energy within 1e-7 of PySCF; failed and cancelled points are gaps",
  "Q-S03": "an unsupported input is disabled with its reason and refused by the API",
  "Q-S05": "no completion percentage; a cancelled run shows no energy",
  "Q-S06": "field views name quantity, units, grid and isovalue",
  "Q-S07": "every export line matches its checksum",
  "Q-S08": "the same request gives the same artifact bytes",
  "Q-S17": "every energy, orbital and check equals the raw artifact",
};

export function gateRows(results: readonly Result[], meta: { commit: string; digest: string; arch: "arm64" | "amd64" }): Row[] {
  return Object.entries(TARGETS).map(([gate, target]) => {
    const own = results.filter((r) => new RegExp(`\\bT-${gate}\\b`).test(r.title));
    return {
      gate,
      status: own.length > 0 && own.every((r) => r.status === "passed") ? "pass" : "fail",
      tests: own.map((r) => r.title),
      observed: Object.assign({}, ...own.map((r) => r.observed)),
      target,
      commit: meta.commit,
      workerDigests: { bqchem: meta.digest },
      arch: meta.arch,
    };
  });
}
