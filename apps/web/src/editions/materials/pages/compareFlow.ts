// What the compare content reads: per run its attempt, artifacts and thermo rows, and the RDF analyses in the URL.
import type { ArtifactListResponse, AttemptSnapshot, SeriesTable } from "@bstudio/contracts";
import type { Effect, Flow, Reply } from "../../../app/flow.ts";
import { thermoTable } from "../model/thermo.ts";
import { analysisFlow } from "./analysisFlow.ts";

export type ComparedRun = { readonly attempt: AttemptSnapshot; readonly list: ArtifactListResponse; readonly thermo: SeriesTable | null };
export type Compared = { readonly runs: readonly ComparedRun[]; readonly rdf: readonly (SeriesTable | null)[] };

class Ask extends Error {
  constructor(readonly step: { effect: Effect } | { error: Extract<Reply, { ok: false }>["error"] }) {
    super("ask");
  }
}

/** `runs` and `rdf` are attempt ids in run order; rdf ids are used only when there is one per run. */
export function compareFlow(runs: readonly string[], rdf: readonly string[]): Flow<Compared> {
  return (replies) => {
    let at = 0;
    const read = <T>(effect: Effect): T => {
      const reply = replies[at++];
      if (!reply) throw new Ask({ effect });
      if (!reply.ok) throw new Ask({ error: reply.error });
      return reply.value as T;
    };
    try {
      const compared = runs.map((id): ComparedRun => {
        const attempt = read<AttemptSnapshot>({ call: "getAttempt", args: [id] });
        const list = read<ArtifactListResponse>({ call: "listArtifacts", args: [id] });
        const artifact = list.artifacts.find((a) => a.name === "thermo.bsar");
        if (!artifact) return { attempt, list, thermo: null };
        const rows = read<Float64Array>({ call: "rows", args: [artifact, 0, artifact.shape![0]] });
        const columns = (list.manifest!.summary as unknown as { thermo_columns: string[] }).thermo_columns;
        return { attempt, list, thermo: thermoTable(columns, rows) };
      });
      const curves = (rdf.length === runs.length ? rdf : []).map((id) => {
        const flow = analysisFlow(id, "rdf");
        const got: Reply[] = [];
        for (;;) {
          const step = flow(got);
          if ("done" in step) return step.done.table;
          if ("error" in step) throw new Ask(step);
          got.push({ ok: true, value: read(step.effect) });
        }
      });
      return { done: { runs: compared, rdf: curves } };
    } catch (e) {
      if (e instanceof Ask) return e.step;
      throw e;
    }
  };
}
