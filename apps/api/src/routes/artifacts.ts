import {
  API_PREFIX,
  ARTIFACT_HEADERS,
  type ArrayDtype,
  type ArtifactInfo,
  type ArtifactListResponse,
  MAX_ARTIFACT_CHUNK_BYTES,
  type Validity,
} from "@bstudio/contracts";
import { DTYPE_BYTES, openVerified, Refusal, refuse, type Sql } from "@bstudio/server-kit";
import { type Ctx, type Deps, type Mount, uuidParam } from "../app.ts";
import { decodeJson } from "./recipes.ts";

export type ArtifactRow = {
  id: string;
  attempt_id: string;
  name: string;
  kind: string;
  sha256: string;
  bytes: number;
  block_sha256: string[];
  dtype: ArrayDtype | null;
  shape: (number | string)[] | null;
  payload_offset: number | null;
  units: string | null;
  validity: Validity;
};

const info = (r: ArtifactRow): ArtifactInfo => ({
  id: r.id,
  attemptId: r.attempt_id,
  name: r.name,
  kind: r.kind,
  sha256: r.sha256,
  bytes: r.bytes,
  dtype: r.dtype,
  shape: r.shape?.map(Number) ?? null,
  units: r.units,
  validity: r.validity,
});

/** A range of a stored artifact; a damaged file is flagged, logged and answered with `integrity`. */
export async function readRange(
  deps: Deps,
  c: Ctx,
  row: ArtifactRow,
  start: number,
  length: number,
): Promise<ReadableStream<Uint8Array>> {
  const opened = await openVerified(deps.config.dataDir, row.sha256, row.block_sha256, start, length);
  if (opened.ok) return opened.value;
  await markCorrupt(deps.sql, row.sha256);
  deps.log({
    event: "artifact_integrity_failed",
    kind: row.kind,
    expected: row.sha256.slice(0, 12),
    actual: "",
    attempt_id: row.attempt_id,
    trace_id: c.get("traceId"),
  });
  throw new Refusal(opened.error);
}

async function markCorrupt(sql: Sql, sha256: string): Promise<void> {
  await sql`update app.artifacts set corrupt_at = coalesce(corrupt_at, clock_timestamp()) where sha256 = ${sha256}`;
}

const count = (text: string | undefined, fallback: number): number => {
  if (text === undefined) return fallback;
  if (!/^\d{1,15}$/.test(text)) refuse("validation", "offset and count must be non-negative integers");
  return Number(text);
};

export const artifacts: Mount = (app, deps) => {
  const { sql } = deps;

  app.get(`${API_PREFIX}/attempts/:aid/artifacts`, async (c) => {
    const id = uuidParam(c, "aid");
    const [attempt] = await sql<{ config: Uint8Array }[]>`
      select r.config from app.attempts a join app.jobs j on j.id = a.job_id join app.projects p on p.id = j.project_id
        join app.recipe_revisions r on r.id = j.recipe_id where a.id = ${id} and p.deleted_at is null`;
    if (attempt === undefined) refuse("not_found", "attempt not found");
    const rows = await sql<ArtifactRow[]>`select * from app.artifacts where attempt_id = ${id} order by name`;
    const manifestRow = rows.find((r) => r.name === "manifest.json");
    const manifest = manifestRow === undefined ? null : decodeJson<ArtifactListResponse["manifest"]>(
      new Uint8Array(
        await new Response(await readRange(deps, c, manifestRow, 0, manifestRow.bytes)).arrayBuffer(),
      ),
    );
    return c.json(
      { manifest, config: decodeJson(attempt.config), artifacts: rows.map(info) } satisfies ArtifactListResponse,
    );
  });

  // Rows of dimension 0 for arrays, bytes for other files.
  app.get(`${API_PREFIX}/artifacts/:id/data`, async (c) => {
    const id = uuidParam(c, "id");
    const [row] = await sql<ArtifactRow[]>`
      select f.* from app.artifacts f join app.attempts a on a.id = f.attempt_id join app.jobs j on j.id = a.job_id
        join app.projects p on p.id = j.project_id where f.id = ${id} and p.deleted_at is null`;
    if (row === undefined) refuse("not_found", "artifact not found");
    const shape = row.dtype === null ? null : row.shape!.map(Number);
    const rowBytes = shape === null ? 1 : shape.slice(1).reduce((a, b) => a * b, DTYPE_BYTES[row.dtype!]);
    const rows = shape === null ? row.bytes : shape[0];
    const offset = count(c.req.query("offset"), 0);
    const wanted = count(c.req.query("count"), Math.max(0, rows - offset));
    if (wanted * rowBytes > MAX_ARTIFACT_CHUNK_BYTES) refuse("payload_too_large", "more than 8 MiB in one request");
    if (offset + wanted > rows) refuse("validation", "range is outside the artifact");
    const start = (shape === null ? 0 : row.payload_offset!) + offset * rowBytes;
    const body = await readRange(deps, c, row, start, wanted * rowBytes);
    return new Response(body, {
      headers: {
        "content-type": "application/octet-stream",
        "content-length": String(wanted * rowBytes),
        [ARTIFACT_HEADERS.dtype]: row.dtype ?? "",
        [ARTIFACT_HEADERS.shape]: (shape === null ? [wanted] : [wanted, ...shape.slice(1)]).join(","),
        [ARTIFACT_HEADERS.offset]: String(offset),
        ETag: row.sha256,
      },
    });
  });
};
