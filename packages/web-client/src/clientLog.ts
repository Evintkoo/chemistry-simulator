export type ClientLevel = "debug" | "info";
export type ClientFields = {
  readonly code?: string;
  readonly traceId?: string | null;
  readonly attemptId?: string;
  readonly status?: string | number | null;
  readonly route?: string;
};
export type ClientEvent = ClientFields & { readonly ts: number; readonly level: ClientLevel; readonly event: string };
export type ClientLog = {
  info(event: string, fields?: ClientFields): void;
  debug(event: string, fields?: ClientFields): void;
  entries(): readonly ClientEvent[];
};

const FIELDS = ["code", "traceId", "attemptId", "status", "route"] as const;
const MAX_EVENTS = 200;
const MAX_BYTES = 65536;

export function logLevel(dev: boolean): ClientLevel {
  return dev ? "debug" : "info";
}

export function createClientLog(o: { level: ClientLevel; now(): number; print?(e: object): void }): ClientLog {
  const events: ClientEvent[] = [];
  const sizes: number[] = [];
  let bytes = 2; // the brackets of the serialized array
  const encoder = new TextEncoder();

  function add(level: ClientLevel, event: string, fields: ClientFields = {}): void {
    if (level === "debug" && o.level === "info") return;
    // Only listed fields are copied: structures, names and raw error text never get in.
    const kept: Record<string, unknown> = {};
    for (const name of FIELDS) {
      const value: unknown = fields[name];
      if (typeof value === "string" || typeof value === "number" || value === null) kept[name] = value;
    }
    const entry = { ts: o.now(), level, event, ...kept } as ClientEvent;
    const size = encoder.encode(JSON.stringify(entry)).length + 1;
    events.push(entry);
    sizes.push(size);
    bytes += size;
    while (events.length > MAX_EVENTS || bytes > MAX_BYTES) {
      events.shift();
      bytes -= sizes.shift() ?? 0;
    }
    o.print?.(entry);
  }

  return {
    info: (event, fields) => add("info", event, fields),
    debug: (event, fields) => add("debug", event, fields),
    entries: () => events.slice(),
  };
}
