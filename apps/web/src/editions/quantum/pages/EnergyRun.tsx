import { useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import type { AttemptSnapshot } from "@bstudio/contracts";
import { sendOnce } from "@bstudio/web-client";
import type { LiveRun } from "../../../app/editionRegistry.ts";
import { useApi, useCapabilities } from "../../../app/providers.tsx";
import { useAction } from "../../../app/useAction.ts";
import { useFlow } from "../../../app/useFlow.ts";
import { runIntents, scfDataFlow } from "../model/scfPage.ts";
import { EnergyRunView, runGate } from "../ui/EnergyRunView.tsx";

export default function EnergyRun({ run, live }: { run: AttemptSnapshot; live: LiveRun }) {
  const api = useApi();
  const action = useAction();
  const capabilities = useCapabilities();
  const navigate = useNavigate();
  const [keys] = useState(() => new Map<string, string>());
  const flow = useMemo(() => scfDataFlow(run.id), [run.id, run.state]);
  const intents = runIntents({ api, action, sendOnce, keys, navigate });
  return (
    <EnergyRunView run={run} data={useFlow(flow)} log={api.log} action={action}
      gate={runGate(capabilities.data, live.connectivity)}
      onRunAgain={() => void intents.runAgain(run.projectId, run.recipeId)} />
  );
}
