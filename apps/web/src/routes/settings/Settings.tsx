import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CapabilitiesResponse, JobListResponse, PreferencesResponse, UpdatePreferencesRequest } from "@bstudio/contracts";
import { Button, Checkbox, Select, SettingsPanel, SettingsTemplate, Spinner } from "@bstudio/ui";
import type { ApiError, ClientEvent } from "@bstudio/web-client";
import { ActionError } from "../../app/ActionError.tsx";
import { download } from "../../app/editionKit.ts";
import { PageError } from "../../app/errors.tsx";
import { useApi, useCapabilities } from "../../app/providers.tsx";
import { useAction } from "../../app/useAction.ts";
import { useRunPages } from "../../features/jobs/api/queries.ts";
import { preferencesQuery } from "../../features/settings/api/queries.ts";
import { formatBytes, retentionText } from "../../features/settings/model/viewModels.ts";

export type SettingsViewProps = {
  readonly preferences: PreferencesResponse;
  readonly storage: CapabilitiesResponse["storage"];
  readonly retentionDays: number;
  readonly log: readonly ClientEvent[];
  readonly jobs: JobListResponse | null;
  readonly onOlderRuns?: (() => void) | null;
  readonly actionError: ApiError | null;
  onPreferences(change: UpdatePreferencesRequest): void;
  onDiagnostics(attemptIds: string[]): void;
  onDownloadLog(): void;
  onReload(): void;
};

export function SettingsView(p: SettingsViewProps) {
  const [chosen, setChosen] = useState<readonly string[]>([]);
  return (
    <SettingsTemplate heading="Preferences">
      <ActionError error={p.actionError} onReload={p.onReload} />
      <SettingsPanel
        preferences={
          <>
            <label htmlFor="theme">Theme</label>
            <Select id="theme" value={p.preferences.theme}
              onChange={(theme) => p.onPreferences({ theme: theme as PreferencesResponse["theme"] })}
              options={[{ value: "system", label: "System default" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} />
            <label htmlFor="number-format">Number format</label>
            <Select id="number-format" value={p.preferences.numberFormat}
              onChange={(numberFormat) => p.onPreferences({ numberFormat: numberFormat as PreferencesResponse["numberFormat"] })}
              options={[{ value: "auto", label: "Automatic" }, { value: "scientific", label: "Scientific" }]} />
          </>
        }
        storage={<p>{formatBytes(p.storage.usedBytes)} used, {formatBytes(p.storage.freeBytes)} free</p>}
        retention={<p>{retentionText(p.retentionDays)}</p>}
        diagnostics={
          <>
            <details>
              <summary>Choose runs to include…</summary>
            {p.jobs?.items.map(({ attempt: a }) => (
              <Checkbox key={a.id} id={`diagnostics-${a.id}`} label={`${a.projectName}: ${a.action}, ${a.createdAt}`}
                checked={chosen.includes(a.id)}
                onChange={(on) => setChosen((c) => (on ? [...c, a.id] : c.filter((id) => id !== a.id)))} />
            ))}
              {p.onOlderRuns ? <Button variant="secondary" onPress={p.onOlderRuns}>Show older runs</Button> : null}
            </details>
            <div className="ui-row">
              <Button variant="secondary" onPress={() => p.onDiagnostics([...chosen])}>Download diagnostics</Button>
              <Button variant="secondary" onPress={p.onDownloadLog}>Download log</Button>
            </div>
            <details>
              <summary>Events in this browser tab</summary>
              <pre tabIndex={0}>{p.log.map((e) => JSON.stringify(e)).join("\n")}</pre>
            </details>
          </>
        }
      />
    </SettingsTemplate>
  );
}

const json = (value: unknown) => new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });

export function SettingsRoute() {
  const api = useApi();
  const action = useAction();
  const preferences = useQuery(preferencesQuery(api));
  const capabilities = useCapabilities();
  const jobs = useRunPages(api, {});
  const error = (preferences.error ?? capabilities.error) as ApiError | null;
  if (error) return <PageError heading="Preferences" error={error} onRetry={action.reload} />;
  const current = preferences.data;
  if (!current || !capabilities.data) return <Spinner label="Loading" />;
  return (
    <SettingsView preferences={current} storage={capabilities.data.storage} retentionDays={capabilities.data.retentionDays}
      log={api.log.entries()} jobs={jobs.jobs} onOlderRuns={jobs.older} actionError={action.error} onReload={action.reload}
      onPreferences={(change) => void action.run(() => api.updatePreferences(change, { ifMatch: current.rowVersion }))}
      onDiagnostics={(attemptIds) => void action.run(() => api.exportDiagnostics({ attemptIds }), (bundle) => download(json(bundle), "diagnostics.json"))}
      onDownloadLog={() => download(json(api.log.entries()), "client-log.json")} />
  );
}
