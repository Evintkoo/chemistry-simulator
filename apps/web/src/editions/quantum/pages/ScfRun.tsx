import { useMemo } from "react";
import type { AttemptSnapshot } from "@bstudio/contracts";
import type { LiveRun } from "../../../app/editionRegistry.ts";
import { useApi } from "../../../app/providers.tsx";
import { useFlow } from "../../../app/useFlow.ts";
import { scfDataFlow } from "../model/scfPage.ts";
import { ScfRunView } from "../ui/ScfRunView.tsx";

export default function ScfRun({ run, live }: { run: AttemptSnapshot; live: LiveRun }) {
  const api = useApi();
  // Read again when the state changes: a finished run has files a running one did not.
  const flow = useMemo(() => scfDataFlow(run.id), [run.id, run.state]);
  return <ScfRunView run={run} live={live} data={useFlow(flow)} log={api.log} />;
}
