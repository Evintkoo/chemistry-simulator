// The studies a box run can start: its temperature or density varied, or one atom removed from a relaxation.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { AttemptSnapshot, StudyRequest } from "@bstudio/contracts";
import { Button, FormField } from "@bstudio/ui";
import { sendOnce } from "@bstudio/web-client";
import { ActionError } from "../../../app/ActionError.tsx";
import type { StudyProps } from "../../../app/editionRegistry.ts";
import { useApi } from "../../../app/providers.tsx";
import { useAction } from "../../../app/useAction.ts";
import { artifactsQuery } from "../../../features/results/api/queries.ts";
import { parseSweep, type StudySpec, type SweepRaw } from "../model/sweep.ts";

type Config = {
  readonly seed?: number | null; readonly initial_temperature?: number; readonly sampler?: { readonly temperature?: number };
  readonly structure?: { readonly cell?: readonly number[]; readonly atoms?: { readonly ids?: readonly number[] } };
};

export function sweepDefaults(config: Config): SweepRaw {
  const temperature = config.sampler?.temperature ?? config.initial_temperature ?? 1.2;
  const cell = config.structure?.cell;
  const atoms = config.structure?.atoms?.ids?.length;
  const density = cell && atoms ? Number((atoms / cell.reduce((v, x) => v * x, 1)).toPrecision(3)) : 0.8;
  const around = [0.6, 0.8, 1, 1.2].map((f) => Number((temperature * f).toPrecision(3)));
  return { temperatures: around.join(", "), densities: String(density), seeds: String(config.seed ?? 1) };
}

export function StudySheet({ run, onStarted }: StudyProps & { readonly run: AttemptSnapshot }) {
  const api = useApi();
  const action = useAction();
  const [intents] = useState(() => new Map<string, string>());
  const [edited, setEdited] = useState<SweepRaw | null>(null);
  const list = useQuery(artifactsQuery(api, run.id, run.state));
  const config = list.data?.config as unknown as Config | undefined;
  if (!config) return <p role="status">{list.error ? "The setup of this run could not be read." : "Reading the setup…"}</p>;

  const start = (spec: StudySpec) => {
    const body = { projectId: run.projectId, recipeId: run.recipeId, ...spec } as StudyRequest;
    const intent = JSON.stringify(body);
    void action.run(
      () => sendOnce(intents, intent, (idempotencyKey) => api.createStudy(body, { idempotencyKey })),
      (study) => onStarted(`/materials/studies/${study.id}`),
    );
  };

  if (run.action === "relax") {
    const atom = config.structure?.atoms?.ids?.[0];
    return (
      <div className="setup-fields">
        <ActionError error={action.error} onReload={action.reload} />
        <p>Remove one atom and relax again, to find what the missing atom costs.</p>
        <Button variant="primary" busy={action.busy} disabled={atom === undefined}
          onPress={() => start({ kind: "vacancy", atomId: atom! })}>Start 2 runs</Button>
      </div>
    );
  }
  const raw = edited ?? sweepDefaults(config);
  const parsed = parseSweep(raw);
  const count = parsed.ok ? parsed.value.temperatures.length * parsed.value.densities.length * parsed.value.seeds.length : 0;
  const field = (key: keyof SweepRaw, label: string) => (
    <FormField id={`study-${key}`} label={label}>
      {(props) => <input id={props.id} aria-describedby={props.describedBy} className="ui-input num" inputMode="decimal" value={raw[key]}
        onChange={(e) => setEdited({ ...raw, [key]: e.target.value })} />}
    </FormField>
  );
  return (
    <div className="setup-fields">
      <ActionError error={action.error} onReload={action.reload} />
      <h3>Vary temperature or density</h3>
      <p>Separate values by commas.</p>
      {field("temperatures", run.action === "md" ? "Starting temperatures" : "Temperatures")}
      {field("densities", "Densities")}
      {field("seeds", "Seeds")}
      {!parsed.ok && parsed.error.map((i) => <p key={i.path} role="alert">{i.message}</p>)}
      <Button variant="primary" busy={action.busy} disabled={!parsed.ok}
        // Disabled while the values do not parse.
        onPress={() => start({ kind: "sweep", ...(parsed as Extract<typeof parsed, { ok: true }>).value })}>{`Start ${count} runs`}</Button>
    </div>
  );
}
