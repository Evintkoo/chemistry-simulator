// The API half of exports: the request and the download. The scheduler writes the ZIP.
import { createHash } from "node:crypto";
import { API_PREFIX, type ExportRequest, type ExportResponse } from "@bstudio/contracts";
import { sha256Hex } from "@bstudio/domain-core/base";
import { isTerminal } from "@bstudio/domain-core/attempt";
import { type ExportRun, planExport } from "@bstudio/domain-core/export";
import { objectPath, Refusal, refuse, type Sql } from "@bstudio/server-kit";
import { idempotencyKey, type Mount, uuidParam } from "../app.ts";
import { jsonBody } from "../body.ts";
import { attemptFiles, lockAttempts } from "./studies.ts";

type ExportRow = {
  id: string;
  state: ExportResponse["state"];
  sha256: string | null;
  bytes: number | null;
  expires_at: Date | null;
  error_code: string | null;
  request_sha256: string;
};

const response = (r: ExportRow): ExportResponse => ({
  id: r.id,
  state: r.state,
  sha256: r.sha256,
  bytes: r.bytes,
  expiresAt: r.expires_at?.toISOString() ?? null,
  errorCode: r.error_code,
});

/** The export, unless one of its projects is in the bin. */
async function visible(sql: Sql, id: string): Promise<ExportRow & { expired: boolean }> {
  const [row] = await sql<(ExportRow & { expired: boolean })[]>`
    select e.*, coalesce(e.expires_at <= clock_timestamp(), true) as expired from app.exports e
     where e.id = ${id} and cardinality(e.attempt_ids) =
       (select count(*) from app.attempts a join app.jobs j on j.id = a.job_id join app.projects p on p.id = j.project_id
         where a.id = any(e.attempt_ids) and p.deleted_at is null)`;
  if (row === undefined) refuse("not_found", "export not found");
  return row;
}

async function size(path: string): Promise<number> {
  return (await Deno.stat(path)).size;
}

async function fileDigest(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of (await Deno.open(path)).readable) hash.update(chunk);
  return hash.digest("hex");
}

export const exports: Mount = (app, deps) => {
  const { sql, config, log } = deps;

  app.post(`${API_PREFIX}/exports`, async (c) => {
    const key = idempotencyKey(c);
    const { attemptIds } = await jsonBody<ExportRequest>(c, "export-request");
    const requestSha256 = await sha256Hex(JSON.stringify(attemptIds));
    const row = await sql.begin(async (tx) => {
      const found = await lockAttempts(tx, attemptIds);
      const [before] = await tx<ExportRow[]>`select * from app.exports where idempotency_key = ${key}`;
      if (before !== undefined) {
        if (before.request_sha256 !== requestSha256) refuse("conflict", "the key was used for another request");
        return before;
      }
      if (!found.every((a) => isTerminal(a.state))) refuse("conflict", "only finished runs can be exported");
      const runs: ExportRun[] = [];
      for (const attempt of found) {
        const { rows, summary } = await attemptFiles(deps, c, tx, attempt.id);
        const original = attempt.original_sha256;
        runs.push({
          attemptId: attempt.id,
          projectName: attempt.project_name,
          validity: attempt.validity,
          artifacts: rows.map((r) => ({ name: r.name, bytes: r.bytes, shape: r.shape?.map(Number) ?? null })),
          summary: summary as ExportRun["summary"],
          original: original === null ? null : {
            bytes: await size(objectPath(config.dataDir, original)),
            redistributable: attempt.original_redistributable,
          },
        });
      }
      const plan = planExport(runs);
      if (!plan.ok) throw new Refusal(plan.error);
      const [inserted] = await tx<ExportRow[]>`
        insert into app.exports (attempt_ids, idempotency_key, request_sha256)
        values (${found.map((a) => a.id)}::uuid[], ${key}, ${requestSha256}) on conflict (idempotency_key) do nothing returning *`;
      if (inserted !== undefined) return inserted;
      // Another request with this key committed first.
      const [other] = await tx<ExportRow[]>`select * from app.exports where idempotency_key = ${key}`;
      if (other.request_sha256 !== requestSha256) refuse("conflict", "the key was used for another request");
      return other;
    });
    return c.json(response(row as ExportRow), 202);
  });

  app.get(`${API_PREFIX}/exports/:id`, async (c) => c.json(response(await visible(sql, uuidParam(c, "id")))));

  app.get(`${API_PREFIX}/exports/:id/download`, async (c) => {
    const id = uuidParam(c, "id");
    const row = await visible(sql, id);
    if (row.state !== "succeeded" || row.expired) refuse("not_found", "there is nothing to download");
    const path = objectPath(config.dataDir, row.sha256!);
    // The whole file is checked before the first byte is sent.
    let digest = "";
    try {
      digest = await fileDigest(path);
    } catch (e) {
      if (!(e instanceof Deno.errors.NotFound)) throw e;
    }
    if (digest !== row.sha256) {
      log({
        event: "artifact_integrity_failed",
        kind: "export",
        expected: row.sha256!.slice(0, 12),
        actual: digest.slice(0, 12),
        trace_id: c.get("traceId"),
      });
      refuse("integrity", "the export file is damaged");
    }
    const file = await Deno.open(path);
    return new Response(file.readable, {
      headers: {
        "content-type": "application/zip",
        "content-length": String(row.bytes),
        "content-disposition": `attachment; filename="export-${id}.zip"`,
      },
    });
  });
};
