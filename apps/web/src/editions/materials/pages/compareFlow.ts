// What the compare content reads: per run its attempt, artifacts and thermo rows, and the RDF analyses in the URL.
import type { ArtifactListResponse, AttemptSnapshot, SeriesTable } from "@bstudio/contracts";
import type { Effect, Flow, Reply } from "../../../app/flow.ts";
import { validityOf, worstValidity } from "../../../features/results/model/viewModels.ts";
import type { RunRdf } from "../model/compare.ts";
import { thermoTable } from "../model/thermo.ts";
import { analysisFlow } from "./analysisFlow.ts";

export type ComparedRun = { readonly attempt: AttemptSnapshot; readonly list: ArtifactListResponse; readonly thermo: SeriesTable | null };
/** `rdf` is keyed by run attempt id; a run without an RDF table has no entry. */
export type Compared = { readonly runs: readonly ComparedRun[]; readonly rdf: ReadonlyMap<string, RunRdf> };

class Ask extends Error {
  constructor(readonly step: { effect: Effect } | { error: Extract<Reply, { ok: false }>["error"] }) {
    super("ask");
  }
}

const sha = (list: ArtifactListResponse) => list.artifacts.find((a) => a.name === "manifest.json")?.sha256;

/** False when the analysis says it was made from another run's manifest, as a hand-edited URL can ask. */
function madeFrom(analysis: ArtifactListResponse, run: ArtifactListResponse): boolean {
  const inputs = (analysis.config as { inputs?: readonly { name: string; sha256: string }[] }).inputs;
  const input = inputs?.find((i) => i.name === "run");
  return input === undefined || sha(run) === undefined || input.sha256 === sha(run);
}

/** `runs` are attempt ids; `rdf` maps a run's attempt id to its analysis attempt id. */
export function compareFlow(runs: readonly string[], rdf: ReadonlyMap<string, string>): Flow<Compared> {
  return (replies) => {
    let at = 0;
    const read = <T>(effect: Effect): T => {
      const reply = replies[at++];
      if (!reply) throw new Ask({ effect });
      if (!reply.ok) throw new Ask({ error: reply.error });
      return reply.value as T;
    };
    const analysis = (id: string) => {
      const flow = analysisFlow(id, "rdf");
      const got: Reply[] = [];
      for (;;) {
        // `read` throws on a failed reply, so the analysis flow never sees one: it asks or it is done.
        const step = flow(got) as Exclude<ReturnType<typeof flow>, { error: unknown }>;
        if ("done" in step) return step.done;
        got.push({ ok: true, value: read(step.effect) });
      }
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
      const curves = new Map(compared.flatMap((run, i): [string, RunRdf][] => {
        const id = rdf.get(runs[i]!);
        if (id === undefined) return [];
        const attempt = read<AttemptSnapshot>({ call: "getAttempt", args: [id] });
        const { table, list } = analysis(id);
        if (!table || !madeFrom(list, run.list)) return [];
        const { validity } = worstValidity([
          { name: "run", validity: validityOf(run.attempt) }, { name: "analysis", validity: validityOf(attempt) },
        ]);
        return [[runs[i]!, { table, validity }]];
      }));
      return { done: { runs: compared, rdf: curves } };
    } catch (e) {
      if (e instanceof Ask) return e.step;
      throw e;
    }
  };
}
