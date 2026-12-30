// Route /materials/reference.
import { useNavigate } from "@tanstack/react-router";
import { Spinner } from "@bstudio/ui";
import type { Api, ApiError } from "@bstudio/web-client";
import extxyz from "../../../../../../examples/materials/two-particle.extxyz?url&no-inline";
import recipe from "../../../../../../examples/materials/two-particle.json?url&no-inline";
import starterMc from "../../../../../../examples/materials/starter-mc.json?url&no-inline";
import starterNve from "../../../../../../examples/materials/starter-nve.json?url&no-inline";
import { ActionError } from "../../../app/ActionError.tsx";
import { PageError } from "../../../app/errors.tsx";
import { useApi, useCapabilities } from "../../../app/providers.tsx";
import { useAction } from "../../../app/useAction.ts";
import { referenceEntries } from "../model/reference.ts";
import { startTutorial } from "../starter.ts";
import { MaterialsReferenceView } from "../ui/MaterialsReferenceView.tsx";

const DOWNLOADS = [
  { name: "two-particle.extxyz", href: extxyz },
  { name: "two-particle.json", href: recipe },
  { name: "starter-nve.json", href: starterNve },
  { name: "starter-mc.json", href: starterMc },
];

export function referenceActions(api: Api, navigate: (to: string) => void) {
  return {
    async startTutorial() {
      const r = await startTutorial(api);
      if (r.ok) navigate(r.value.to);
      return r;
    },
  };
}

export function ReferencePage({ navigate }: { navigate(to: string): void }) {
  const api = useApi();
  const action = useAction();
  const capabilities = useCapabilities();
  if (capabilities.error) return <PageError heading="Materials reference" error={capabilities.error as ApiError} onRetry={() => void capabilities.refetch()} />;
  if (!capabilities.data) return <Spinner label="Loading" />;
  const digest = capabilities.data.editions.find((e) => e.edition === "materials")?.workerDigest ?? "";
  const actions = referenceActions(api, navigate);
  return (
    <MaterialsReferenceView entries={referenceEntries(capabilities.data.references, "materials", digest)} downloads={DOWNLOADS}
      notice={<ActionError error={action.error} onReload={action.reload} />}
      onStartTutorial={() => void action.run(actions.startTutorial)} />
  );
}

export function Reference() {
  const navigate = useNavigate();
  return <ReferencePage navigate={(to) => void navigate({ to })} />;
}
