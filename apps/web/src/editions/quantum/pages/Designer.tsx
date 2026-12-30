import { useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import type { RecipeValidation } from "@bstudio/contracts";
import { sendOnce } from "@bstudio/web-client";
import { useApi, useCapabilities, useConnectivity } from "../../../app/providers.tsx";
import { useAction } from "../../../app/useAction.ts";
import { useFlow } from "../../../app/useFlow.ts";
import { useServerDraft } from "../../../features/drafts/application/useServerDraft.ts";
import { designerFlow, designerIntents } from "../model/designerPage.ts";
import { DesignerView } from "../ui/DesignerView.tsx";

export default function Designer({ projectId }: { projectId: string }) {
  const api = useApi();
  const action = useAction();
  const sync = useServerDraft(api, projectId);
  const capabilities = useCapabilities();
  const connectivity = useConnectivity();
  const navigate = useNavigate();
  const [keys] = useState(() => new Map<string, string>());
  const [inFlight] = useState(() => new Set<string>());
  const [validation, setValidation] = useState<RecipeValidation | null>(null);
  const flow = useMemo(() => designerFlow(projectId), [projectId]);
  const data = useFlow(flow);
  const intents = designerIntents({ api, projectId, action, sendOnce, keys, inFlight, navigate, setValidation });
  return (
    <DesignerView projectId={projectId} data={data} capabilities={capabilities.data} capabilitiesError={capabilities.error}
      connectivity={connectivity} action={action} sync={sync} intents={intents} validation={validation} setValidation={setValidation} />
  );
}
