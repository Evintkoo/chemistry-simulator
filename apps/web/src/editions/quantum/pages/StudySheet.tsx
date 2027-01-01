// The bond length scan, offered for the hydrogen molecule.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { AttemptSnapshot } from "@bstudio/contracts";
import { Button, FormField } from "@bstudio/ui";
import { sendOnce } from "@bstudio/web-client";
import { ActionError } from "../../../app/ActionError.tsx";
import type { StudyProps } from "../../../app/editionRegistry.ts";
import { useApi } from "../../../app/providers.tsx";
import { useAction } from "../../../app/useAction.ts";
import { artifactsQuery } from "../../../features/results/api/queries.ts";
import { canScan, parseDistances } from "../model/scan.ts";

export function StudySheet({ run, onStarted }: StudyProps & { readonly run: AttemptSnapshot }) {
  const api = useApi();
  const action = useAction();
  const [intents] = useState(() => new Map<string, string>());
  const [raw, setRaw] = useState("0.5, 0.6, 0.74, 0.9, 1.1, 1.4, 1.8");
  const list = useQuery(artifactsQuery(api, run.id, run.state));
  const config = list.data?.config as unknown as { structure?: { atoms?: { z: number }[] } } | undefined;
  if (!config) return <p role="status">{list.error ? "The setup of this run could not be read." : "Reading the setup…"}</p>;
  if (!canScan(config.structure?.atoms?.map((a) => a.z) ?? [])) {
    return <p>A bond length scan is offered for the hydrogen molecule (H₂) only.</p>;
  }
  const parsed = parseDistances(raw, "angstrom");
  const distances = parsed.ok ? parsed.value : [];
  const start = () => {
    const body = { projectId: run.projectId, recipeId: run.recipeId, kind: "bond_scan" as const, distancesBohr: distances };
    void action.run(
      () => sendOnce(intents, JSON.stringify(body), (idempotencyKey) => api.createStudy(body, { idempotencyKey })),
      (study) => onStarted(`/quantum/studies/${study.id}`),
    );
  };
  return (
    <div className="setup-fields">
      <ActionError error={action.error} onReload={action.reload} />
      <h3>Bond length scan</h3>
      <FormField id="study-distances" label="Bond lengths (Å), separated by commas">
        {(props) => <input id={props.id} aria-describedby={props.describedBy} className="ui-input num" inputMode="decimal" value={raw} onChange={(e) => setRaw(e.target.value)} />}
      </FormField>
      {!parsed.ok && parsed.error.map((i) => <p key={i.path} role="alert">{i.message}</p>)}
      <Button variant="primary" busy={action.busy} disabled={!parsed.ok} onPress={start}>
        {`Start ${distances.length} runs`}
      </Button>
    </div>
  );
}
