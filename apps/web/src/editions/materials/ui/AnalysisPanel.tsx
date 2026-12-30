// DS-DM06: RDF, MSD and diffusion, with every state an analysis can be in.
import type { SeriesTable, ValidityState } from "@bstudio/contracts";
import { Button, Spinner, ValidityBadge } from "@bstudio/ui";
import { ResultsTable, ScientificChart } from "@bstudio/ui-science";
import type { diffusionText, PanelState } from "../model/analysis.ts";
import { unitLabel } from "../model/units.ts";
import { ModelLimits } from "./ModelLimits.tsx";
import { Scalar } from "./Scalar.tsx";
import { summaryLabel } from "../../../features/results/model/summary.ts";

export type AnalysisPanelProps = {
  readonly kind: "rdf" | "msd";
  readonly state: PanelState<SeriesTable>;
  readonly validity: ValidityState;
  readonly limitations: readonly string[];
  /** MSD only, once the analysis is read. */
  readonly diffusion?: ReturnType<typeof diffusionText>;
  /** Absent on the page of the analysis run itself. */
  readonly compute?: { readonly disabledReason: string | null; readonly busy: boolean; onCompute(): void };
  onExportCsv(csv: string): void;
  onExportPng(png: Blob): void;
};

const NAMES = { rdf: "RDF", msd: "MSD" };
const TITLES = { rdf: "Radial distribution function", msd: "Mean squared displacement" };
const DIFFUSION = [["diffusion", "value"], ["diffusion_stderr", "stderr"], ["diffusion_ci_low", "lo"], ["diffusion_ci_high", "hi"]] as const;

export function AnalysisPanel(p: AnalysisPanelProps) {
  const s = p.state;
  const d = p.diffusion;
  return (
    <section aria-label={TITLES[p.kind]} className="ui-stack">
      <h2>{TITLES[p.kind]}</h2>
      {p.compute && (
        <Button variant="secondary" busy={p.compute.busy} disabled={p.compute.disabledReason !== null}
          {...(p.compute.disabledReason === null ? {} : { disabledReason: p.compute.disabledReason })} onPress={p.compute.onCompute}>
          {`Compute ${NAMES[p.kind]}`}
        </Button>
      )}
      {s.kind === "not_computed" && <p>Not computed.</p>}
      {s.kind === "running" && <Spinner label={`Computing ${NAMES[p.kind]}`} />}
      {s.kind === "unavailable" && <p>{`Not available: ${s.reason}`}</p>}
      {s.kind === "failed" && <p role="alert">{`The analysis failed: ${s.code}`}</p>}
      {s.kind === "ready" && (
        <>
          <ValidityBadge status={p.validity} />
          <ScientificChart title={TITLES[p.kind]} table={s.value} validity={p.validity} limitations={[]}
            onDownloadCsv={p.onExportCsv} onDownloadPng={p.onExportPng} />
          <ResultsTable caption={TITLES[p.kind]} table={s.value} validity={p.validity} onDownloadCsv={p.onExportCsv} />
          {d && ("reason" in d
            ? <p>{`Diffusion coefficient: Not available: ${d.reason}`}</p>
            : DIFFUSION.map(([name, key]) => (
              <Scalar key={name} name={name} label={summaryLabel(name)} value={d[key]} unit={name === "diffusion_stderr" ? unitLabel("diffusion") : unitLabel(name)}
                status={p.validity} />
            )))}
          <ModelLimits limitations={p.limitations} />
        </>
      )}
    </section>
  );
}
