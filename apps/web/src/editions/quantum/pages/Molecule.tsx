import { useMemo, useState } from "react";
import { useApi } from "../../../app/providers.tsx";
import { useAction } from "../../../app/useAction.ts";
import { useFlow } from "../../../app/useFlow.ts";
import { useServerDraft } from "../../../features/drafts/application/useServerDraft.ts";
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
  return <MoleculeView data={data} draft={draft} action={action} pending={pending} intents={intents} setPending={setPending} />;
}
