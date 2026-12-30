// App-wide connectivity from the /health/live heartbeat (W19).
import { reduceConnectivity, type Connectivity } from "@bstudio/web-client";

export const STALE_AFTER_MS = 20000;
export type MonitorEvent = { type: "ok" | "fail" | "offline" | "online" | "tick"; at: number };

export function monitorStep(s: Connectivity, e: MonitorEvent): Connectivity {
  switch (e.type) {
    case "ok": return reduceConnectivity(s, { type: "confirmed", at: e.at });
    case "fail": return reduceConnectivity(s, { type: "failed" });
    case "offline": return reduceConnectivity(s, { type: "offline" });
    case "online": return reduceConnectivity(s, { type: "online" });
    case "tick": return s.status === "live" && s.lastConfirmedAt !== null && e.at - s.lastConfirmedAt >= STALE_AFTER_MS
      ? reduceConnectivity(s, { type: "failed" }) : s;
  }
}
