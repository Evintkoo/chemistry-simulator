import type { DomainError, LogLevel, Result } from "@bstudio/domain-core/base";

export type Config = {
  readonly databaseUrl: string;
  readonly port: number;
  readonly listen: { readonly hostname: string; readonly port: number };
  readonly dataDir: string;
  readonly workDir: string;
  readonly workersFile: string | null;
  readonly slots: number;
  readonly webDir: string | null;
  readonly referencesFile: string | null;
  readonly appVersion: string;
  readonly logLevel: LogLevel;
};

const LEVELS: readonly string[] = ["debug", "info", "warn", "error"];

const parsePort = (text: string): number | null => {
  const n = Number(text);
  return /^[0-9]+$/.test(text) && n >= 1 && n <= 65535 ? n : null;
};

const bad = (name: string): Result<never, DomainError> => ({
  ok: false,
  error: { code: "validation", message: `invalid configuration: ${name}` },
});

export function loadConfig(env: Readonly<Record<string, string | undefined>>): Result<Config, DomainError> {
  const databaseUrl = env.DATABASE_URL ?? "";
  if (!/^postgres(ql)?:\/\//.test(databaseUrl)) return bad("DATABASE_URL");
  const port = parsePort(env.BSTUDIO_PORT || "8080");
  if (port === null) return bad("BSTUDIO_PORT");
  const listen = /^(\[[0-9a-fA-F:]+\]|[^:]+):([0-9]+)$/.exec(env.BSTUDIO_LISTEN || "0.0.0.0:8080");
  const listenPort = listen === null ? null : parsePort(listen[2]);
  if (listen === null || listenPort === null) return bad("BSTUDIO_LISTEN");
  const slots = env.BSTUDIO_SLOTS || "1";
  if (slots !== "1" && slots !== "2") return bad("BSTUDIO_SLOTS");
  const logLevel = env.LOG_LEVEL || "info";
  if (!LEVELS.includes(logLevel)) return bad("LOG_LEVEL");
  return {
    ok: true,
    value: {
      databaseUrl,
      port,
      listen: { hostname: listen[1].replace(/^\[|\]$/g, ""), port: listenPort },
      dataDir: env.BSTUDIO_DATA_DIR || "/data",
      workDir: env.BSTUDIO_WORK_DIR || "/work",
      workersFile: env.BSTUDIO_WORKERS_FILE || null,
      slots: Number(slots),
      webDir: env.BSTUDIO_WEB_DIR || null,
      referencesFile: env.BSTUDIO_REFERENCES_FILE || null,
      appVersion: env.APP_VERSION || "dev",
      logLevel: logLevel as LogLevel,
    },
  };
}

/** `$BSTUDIO_DATA_DIR/engines.json`: written atomically by the scheduler, read by the API on each request. */
export type Engine = {
  readonly edition: "materials" | "quantum";
  readonly path: string;
  readonly digest: string; // "sha256:<hex>" of the worker binary
  readonly engineVersion: string;
  readonly features: readonly string[];
};
export type EnginesFile = { readonly engines: readonly Engine[]; readonly slots: number; readonly engineMemoryMib: number };
