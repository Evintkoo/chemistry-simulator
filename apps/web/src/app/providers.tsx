/// <reference types="vite/client" />
// The one place that creates the API client, the query cache, both workers and the heartbeat.
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { QueryClient, QueryClientProvider, useQuery, type UseQueryResult } from "@tanstack/react-query";
import type { CapabilitiesResponse } from "@bstudio/contracts";
import { NumberFormatProvider } from "@bstudio/ui";
import { createApi, createClientLog, logLevel, type Api, type ApiError, type Connectivity } from "@bstudio/web-client";
// Imported by path, not from the package index, so that three and ECharts stay out of the initial bundle.
import { createArtifactClient } from "../../../../packages/ui-science/src/fields/artifactClient.ts";
import { createMeshClient } from "../../../../packages/ui-science/src/fields/meshClient.ts";
import { capabilitiesQuery, preferencesQuery } from "../features/settings/api/queries.ts";
import { monitorStep, type MonitorEvent } from "./connectivityMonitor.ts";
import { EngineContext } from "./engine.tsx";
import { applyRootAttributes, rootAttributes } from "./rootAttributes.ts";
import { UpdateBanner } from "./UpdateBanner.tsx";
import { isOutdated } from "./version.ts";

declare const __APP_VERSION__: string;

const HEARTBEAT_TIMEOUT_MS = 5000;

type Services = {
  api: Api;
  artifacts: ReturnType<typeof createArtifactClient>;
  mesh: ReturnType<typeof createMeshClient>;
};
const ServicesContext = createContext<Services | null>(null);
const ConnectivityContext = createContext<Connectivity>({ status: "stale", lastConfirmedAt: null });

function useServices(): Services {
  const services = useContext(ServicesContext);
  if (!services) throw new Error("AppProviders is missing");
  return services;
}

export const useApi = (): Api => useServices().api;
export const useArtifactClient = (): Services["artifacts"] => useServices().artifacts;
export const useMeshClient = (): Services["mesh"] => useServices().mesh;
export const useConnectivity = (): Connectivity => useContext(ConnectivityContext);
export const useCapabilities = (): UseQueryResult<CapabilitiesResponse, ApiError> => {
  const api = useApi();
  return useQuery(capabilitiesQuery(api)) as UseQueryResult<CapabilitiesResponse, ApiError>;
};

type Props = { readonly baseUrl?: string; readonly heartbeatMs?: number; onRefresh(): void; readonly children: ReactNode };

/** A development build also writes the log to the console. */
export const printing = (dev: boolean) => (dev ? { print: (e: object) => console.debug(e) } : {});

export function AppProviders({ baseUrl = "", heartbeatMs = 5000, onRefresh, children }: Props) {
  const [outdated, setOutdated] = useState(false);
  const [connectivity, setConnectivity] = useState<Connectivity>({ status: "stale", lastConfirmedAt: null });
  const [engineDown, setEngineDown] = useState(false);
  const [queries] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }));
  const [services] = useState<Services>(() => {
    const dev = import.meta.env.DEV;
    const log = createClientLog({ level: logLevel(dev), now: () => Date.now(), ...printing(dev) });
    const seen = new Set<string>();
    const api = createApi({
      baseUrl,
      fetchImpl: (input, init) => fetch(input, init),
      log,
      onServerVersion(v) {
        if (!isOutdated(__APP_VERSION__, v) || seen.has(v)) return;
        seen.add(v);
        log.info("client_update_available", { code: "version_mismatch" });
        setOutdated(true);
      },
    });
    const artifactWorker = new Worker(new URL("../../../../packages/ui-science/src/fields/artifact.worker.ts", import.meta.url), { type: "module" });
    const meshWorker = new Worker(new URL("../../../../packages/ui-science/src/fields/mesh.worker.ts", import.meta.url), { type: "module" });
    return {
      api,
      artifacts: createArtifactClient(artifactWorker, (code) => log.info("client_artifact_rejected", { code }), baseUrl),
      mesh: createMeshClient(meshWorker),
    };
  });

  useEffect(() => () => {
    services.artifacts.dispose();
    services.mesh.dispose();
  }, [services]);

  useEffect(() => {
    const webgl = (e: Event) => services.api.log.info("client_webgl_lost", { code: (e as CustomEvent<{ code: string }>).detail.code });
    document.addEventListener("bstudio:webgl", webgl);
    return () => document.removeEventListener("bstudio:webgl", webgl);
  }, [services]);

  useEffect(() => {
    let stopped = false;
    const step = (type: MonitorEvent["type"]) => {
      if (!stopped) setConnectivity((s) => monitorStep(s, { type, at: Date.now() }));
    };
    const beat = async () => {
      step("tick");
      // Only an answer that says so: an unreachable server is the connection's news.
      let down = false;
      try {
        const r = await services.api.healthLive({ signal: AbortSignal.timeout(HEARTBEAT_TIMEOUT_MS) });
        down = r.ok && r.value.checks.engine === false;
        step(r.ok ? "ok" : "fail");
      } catch {
        step("fail"); // timed out
      }
      setEngineDown(down);
    };
    const online = () => { step("online"); void beat(); };
    const offline = () => step("offline");
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    void beat();
    const timer = window.setInterval(() => void beat(), heartbeatMs);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
    };
  }, [services, heartbeatMs]);

  return (
    <ServicesContext.Provider value={services}>
      <ConnectivityContext.Provider value={connectivity}>
        <EngineContext.Provider value={engineDown}>
          <QueryClientProvider client={queries}>
            <Preferences>
              <UpdateBanner outdated={outdated} onRefresh={onRefresh} />
              {children}
            </Preferences>
          </QueryClientProvider>
        </EngineContext.Provider>
      </ConnectivityContext.Provider>
    </ServicesContext.Provider>
  );
}

// Theme and number format are stored on the server; until they load, pages follow the system setting (W7).
function Preferences({ children }: { readonly children: ReactNode }) {
  const api = useApi();
  const { data } = useQuery(preferencesQuery(api));
  const theme = data?.theme ?? null;
  useEffect(() => {
    applyRootAttributes(document.documentElement, rootAttributes(window.location.pathname, theme));
  }, [theme]);
  return <NumberFormatProvider value={data?.numberFormat ?? "auto"}>{children}</NumberFormatProvider>;
}
