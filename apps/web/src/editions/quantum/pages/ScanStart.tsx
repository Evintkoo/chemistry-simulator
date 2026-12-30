import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { ArtifactListResponse, AttemptSnapshot } from "@bstudio/contracts";
import { sendOnce, type ApiError } from "@bstudio/web-client";
import type { LiveRun } from "../../../app/editionRegistry.ts";
import { useApi, useCapabilities } from "../../../app/providers.tsx";
import { useAction } from "../../../app/useAction.ts";
import { artifactsQuery } from "../../../features/results/api/queries.ts";
import { scanStartGate } from "../model/scanPage.ts";
import { ScanStartView } from "../ui/ScanStartView.tsx";

export default function ScanStart({ run, live }: { run: AttemptSnapshot; live: LiveRun }) {
  const api = useApi();
  const caps = useCapabilities();
  const action = useAction();
  const navigate = useNavigate();
  const [intents] = useState(() => new Map<string, string>());
  const artifacts = useQuery(artifactsQuery(api, run.id, run.state));

  return (
    <ScanStartView error={artifacts.error as ApiError | null} actionError={action.error} busy={action.busy} onReload={action.reload}
      gate={scanStartGate(artifacts.data as ArtifactListResponse | undefined, caps.data, live.connectivity)}
      onSubmit={(distancesBohr) => void action.run(
        () => sendOnce(intents, `scan:${run.recipeId}:${distancesBohr.join(",")}`, (idempotencyKey) =>
          api.createStudy({ projectId: run.projectId, recipeId: run.recipeId, kind: "bond_scan", distancesBohr }, { idempotencyKey })),
        (study) => void navigate({ to: `/quantum/studies/${study.id}` }),
      )} />
  );
}
