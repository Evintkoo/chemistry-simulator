import { useNavigate } from "@tanstack/react-router";
import type { ApiError } from "@bstudio/web-client";
import sampleConfig from "../../../../../../examples/quantum/h2-starter.config.json?url&no-inline";
import { useApi, useCapabilities } from "../../../app/providers.tsx";
import { useAction } from "../../../app/useAction.ts";
import { h2Starter } from "../index.ts";
import { referenceState } from "../model/referencePage.ts";
import { ReferenceView } from "../ui/ReferenceView.tsx";

export default function Reference() {
  const api = useApi();
  const caps = useCapabilities();
  const action = useAction();
  const navigate = useNavigate();
  return (
    <ReferenceView error={caps.error as ApiError | null} actionError={action.error} entries={referenceState(caps.data)} replay={{ href: sampleConfig, label: "H2 sample config" }}
      onReload={action.reload}
      onStartTutorial={() => void action.run(() => h2Starter.start(api), ({ to }) => void navigate({ to }))} />
  );
}
