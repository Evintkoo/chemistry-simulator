import { useQuery } from "@tanstack/react-query";
import type { HealthResponse } from "@bstudio/contracts";
import { DocumentationLayout, NetworkStatus, Spinner } from "@bstudio/ui";
import type { ApiError } from "@bstudio/web-client";
import { RouteError } from "../../app/errors.tsx";
import { useApi } from "../../app/providers.tsx";
import { unwrap } from "../../app/query.ts";

declare const __APP_VERSION__: string;
declare const __APP_COMMIT__: string;

export type AboutViewProps = {
  readonly version: string;
  readonly commit: string;
  readonly health: HealthResponse | null;
  readonly error: ApiError | null;
  readonly lastConfirmedAt: number | null;
};

export function AboutView({ version, commit, health, error, lastConfirmedAt }: AboutViewProps) {
  return (
    <DocumentationLayout heading="About">
      <dl>
        <dt>Version</dt><dd>{version}</dd>
        <dt>Commit</dt><dd>{commit}</dd>
      </dl>
      <h2>Health checks</h2>
      {health || error ? <NetworkStatus status={error ? "stale" : "live"} lastConfirmedAt={lastConfirmedAt} /> : <Spinner label="Checking" />}
      {error ? <RouteError error={error} /> : null}
      {health ? (
        <ul>
          {Object.entries(health.checks).map(([name, ok]) => <li key={name}>{name}: {ok ? "passed" : "failed"}</li>)}
        </ul>
      ) : null}
    </DocumentationLayout>
  );
}

export function AboutRoute() {
  const api = useApi();
  const { data, error, dataUpdatedAt } = useQuery<HealthResponse, ApiError>({
    queryKey: ["app", "all", "health", "ready", 0],
    queryFn: ({ signal }) => unwrap(api.healthReady({ signal })),
    refetchInterval: 5000,
    gcTime: 0, // never cached
  });
  return (
    <AboutView version={__APP_VERSION__} commit={typeof __APP_COMMIT__ === "string" ? __APP_COMMIT__ : "unknown"}
      health={data ?? null} error={error} lastConfirmedAt={dataUpdatedAt || null} />
  );
}
