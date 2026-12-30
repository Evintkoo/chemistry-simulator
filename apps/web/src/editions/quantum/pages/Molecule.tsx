import { useMemo, useState } from "react";
import { Button } from "@bstudio/ui";
import { useApi } from "../../../app/providers.tsx";
import { useAction } from "../../../app/useAction.ts";
import { useFlow } from "../../../app/useFlow.ts";
import { useServerDraft } from "../../../features/drafts/application/useServerDraft.ts";
import { LeaveGuard } from "../../../features/drafts/ui/DraftStatus.tsx";
import { moleculeFlow, moleculeIntents, type Pending } from "../model/moleculePage.ts";
import { MoleculeView } from "../ui/MoleculeView.tsx";

export default function Molecule({ projectId }: { projectId: string }) {
  const api = useApi();
  const action = useAction();
  const draft = useServerDraft(api, projectId);
  const [pending, setPending] = useState<Pending | null>(null);
  const [version, setVersion] = useState(0);
  // A new version is a new flow, which reads the project again.
  const flow = useMemo(() => moleculeFlow(projectId), [projectId, version]);
  const data = useFlow(flow);
  const intents = moleculeIntents({ api, projectId, action, setPending, draft, setVersion });
  return (
    <>
      <LeaveGuard sync={draft} />
      {draft.state.status === "failed" && (
        <div className="ui-card ui-notice ui-row" role="alert">
          <span>The draft could not be saved.</span>
          <Button variant="secondary" onPress={draft.flush}>Retry saving</Button>
        </div>
      )}
      <MoleculeView data={data} draft={draft} action={action} pending={pending} intents={intents} setPending={setPending} />
    </>
  );
}
