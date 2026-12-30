export type Connectivity = {
  readonly status: "live" | "polling" | "stale" | "offline";
  readonly lastConfirmedAt: number | null;
};
export type ConnectivityEvent =
  | { readonly type: "confirmed"; readonly at: number }
  | { readonly type: "failed" | "offline" | "online" | "polling" };

export function reduceConnectivity(s: Connectivity, e: ConnectivityEvent): Connectivity {
  switch (e.type) {
    case "confirmed":
      return { status: "live", lastConfirmedAt: e.at };
    case "failed":
      return s.status === "offline" ? s : { ...s, status: "stale" };
    case "offline":
      return { ...s, status: "offline" };
    case "online":
      return s.status === "offline" ? { ...s, status: "stale" } : s;
    case "polling":
      return s.status === "live" || s.status === "polling" ? { ...s, status: "polling" } : s;
  }
}

export function canSubmit(s: Connectivity): boolean {
  return s.status === "live" || s.status === "polling";
}
