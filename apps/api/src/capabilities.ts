// What the machine can do right now. The scheduler publishes engines.json; the API has no worker binaries.
import { API_PREFIX } from "@bstudio/contracts";
import type {
  BasisCatalog,
  BasisSet,
  CapabilitiesResponse,
  Edition,
  EditionCapabilities,
  ReferenceRow,
} from "@bstudio/contracts";
import type { Engine, EnginesFile, Sql } from "@bstudio/server-kit";
import type { Mount } from "./app.ts";

const ACTIONS: Record<Edition, readonly string[]> = {
  materials: ["md", "mc", "relax", "analyze"],
  quantum: ["scf", "field"],
};

const CATALOG = new URL("../../../packages/domain-core/data/basis-catalog.json", import.meta.url);

/** Available bytes from `df -Pk <dir>` output. */
export function parseDf(text: string): number {
  const match = /\s(\d+)\s+(\d+)\s+(\d+)\s+\d+%/.exec(text.trim().split("\n").slice(1).join("\n"));
  if (match === null) throw new Error("unreadable df output");
  return Number(match[3]) * 1024;
}

async function output(command: string, args: string[]): Promise<string> {
  const result = await new Deno.Command(command, { args, stdout: "piped", stderr: "null" }).output();
  // du reports files that vanished while it walked (tmp/), yet still prints the total.
  const text = new TextDecoder().decode(result.stdout);
  if (!result.success && text === "") throw new Error(`${command} failed`);
  return text;
}

export async function diskFreeBytes(dir: string): Promise<number> {
  return parseDf(await output("df", ["-Pk", dir]));
}

export async function diskUsedBytes(dir: string): Promise<number> {
  return Number((await output("du", ["-sk", dir])).split(/\s/)[0]) * 1024;
}

/** Null until the scheduler has published it. */
export async function readEngines(dataDir: string): Promise<EnginesFile | null> {
  try {
    return JSON.parse(await Deno.readTextFile(`${dataDir}/engines.json`)) as EnginesFile;
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) return null;
    throw e;
  }
}

async function basisSets(): Promise<BasisSet[]> {
  return (JSON.parse(await Deno.readTextFile(CATALOG)) as BasisCatalog).entries;
}

export async function editionCapabilities(engine: Engine): Promise<EditionCapabilities> {
  return {
    edition: engine.edition,
    engineVersion: engine.engineVersion,
    workerDigest: engine.digest,
    actions: engine.features.filter((f) => ACTIONS[engine.edition].includes(f)),
    features: [...engine.features],
    basisSets: engine.edition === "quantum" ? await basisSets() : [],
  };
}

async function references(sql: Sql, current: readonly string[]): Promise<ReferenceRow[]> {
  const rows = await sql<
    {
      gate: string;
      dataset_version: string;
      input_sha256: string;
      engine_digest: string;
      tolerance: number;
      measured: number | null;
      status: ReferenceRow["status"];
      citation: string;
    }[]
  >`select * from app.verifications order by gate, dataset_version, input_sha256, engine_digest`;
  return rows.map((r) => {
    const stale = !current.includes(r.engine_digest);
    return {
      gate: r.gate,
      datasetVersion: r.dataset_version,
      measured: stale ? null : r.measured,
      tolerance: r.tolerance,
      status: stale ? "not_run" : r.status,
      inputSha256: r.input_sha256,
      engineDigest: r.engine_digest,
      citation: r.citation,
    };
  });
}

const FIELDS = ["gate", "datasetVersion", "inputSha256", "engineDigest", "citation"] as const;

function isReferenceRow(row: unknown): row is ReferenceRow {
  if (typeof row !== "object" || row === null) return false;
  const r = row as Record<string, unknown>;
  return FIELDS.every((f) => typeof r[f] === "string") && Number.isFinite(r.tolerance) &&
    (r.measured === null || Number.isFinite(r.measured)) && ["pass", "fail", "not_run"].includes(r.status as string);
}

/** Replaces the reference table with the shipped file; an absent file means no rows. */
export async function loadReferences(sql: Sql, file: string | null): Promise<void> {
  let rows: unknown = [];
  if (file !== null) {
    try {
      rows = JSON.parse(await Deno.readTextFile(file));
    } catch (e) {
      if (!(e instanceof Deno.errors.NotFound)) throw e;
    }
  }
  if (!Array.isArray(rows) || !rows.every(isReferenceRow)) throw new Error("invalid references file");
  const seen = new Set<string>();
  for (const r of rows) {
    const key = JSON.stringify([r.gate, r.datasetVersion, r.inputSha256, r.engineDigest]);
    if (seen.has(key)) {
      throw new Error(
        `duplicate reference row: gate ${r.gate}, dataset ${r.datasetVersion}, input ${r.inputSha256}, engine ${r.engineDigest}`,
      );
    }
    seen.add(key);
  }
  await sql.begin(async (tx) => {
    await tx`delete from app.verifications`;
    for (const r of rows) {
      await tx`insert into app.verifications (gate, dataset_version, input_sha256, engine_digest, tolerance, measured, status, citation)
        values (${r.gate}, ${r.datasetVersion}, ${r.inputSha256}, ${r.engineDigest}, ${r.tolerance}, ${r.measured}, ${r.status}, ${r.citation})`;
    }
  });
}

export async function capabilities(sql: Sql, dataDir: string): Promise<CapabilitiesResponse> {
  const published = await readEngines(dataDir);
  const engines = published?.engines ?? [];
  const [queue] = await sql<{ queued: number; running: number }[]>`
    select count(*) filter (where state = 'queued')::int as queued,
           count(*) filter (where state in ('starting','running','cancelling','finalizing'))::int as running from app.attempts`;
  return {
    editions: await Promise.all(engines.map(editionCapabilities)),
    limits: {
      maxAtoms: 32768,
      maxAo: 64,
      maxUploadBytes: 67108864,
      maxGrid: 128,
      maxMemoryMib: 4096,
      maxStudyPoints: 64,
      defaultMemoryMib: Math.min(2048, Math.floor((published?.engineMemoryMib ?? 4096) / 2)),
    },
    queue: { running: queue.running, queued: queue.queued, slots: published?.slots ?? 0, maxQueued: 64 },
    storage: { usedBytes: await diskUsedBytes(dataDir), freeBytes: await diskFreeBytes(dataDir) },
    retentionDays: 30,
    references: await references(sql, engines.map((e) => e.digest)),
  };
}

export const capabilityRoutes: Mount = (app, { sql, config }) => {
  app.get(`${API_PREFIX}/capabilities`, async (c) => c.json(await capabilities(sql, config.dataDir)));
};
