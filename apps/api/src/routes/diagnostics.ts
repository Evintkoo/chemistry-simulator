import { API_PREFIX, type AttemptState, type DiagnosticsBundle, type DiagnosticsRequest } from "@bstudio/contracts";
import { refuse } from "@bstudio/server-kit";
import type { Mount } from "../app.ts";
import { isUuid } from "../app.ts";
import { jsonBody } from "../body.ts";

type Row = {
  id: string;
  state: AttemptState;
  error_code: string | null;
  wall_ms: number | null;
  engine_version: string | null;
  worker_digest: string | null;
};

export const diagnostics: Mount = (app, { sql, config }) => {
  app.post(`${API_PREFIX}/diagnostics/export`, async (c) => {
    const { attemptIds } = await jsonBody<DiagnosticsRequest>(c, "diagnostics-request");
    if (!attemptIds.every(isUuid)) refuse("not_found", "attempt not found");
    const rows = await sql<Row[]>`
      select a.id, a.state, a.error_code, a.wall_ms, a.engine_version, a.worker_digest
        from app.attempts a join app.jobs j on j.id = a.job_id join app.projects p on p.id = j.project_id
       where a.id = any(${attemptIds}::uuid[]) and p.deleted_at is null order by a.created_at, a.id`;
    if (rows.length !== new Set(attemptIds).size) refuse("not_found", "attempt not found");
    // Only these fields: no names, structures or paths.
    const bundle: DiagnosticsBundle = {
      generatedAt: new Date().toISOString(),
      version: config.appVersion,
      attempts: rows.map((r) => ({
        id: r.id,
        state: r.state,
        errorCode: r.error_code,
        wallMs: r.wall_ms,
        engineVersion: r.engine_version ?? "",
        workerDigest: r.worker_digest ?? "",
      })),
    };
    return c.json(bundle);
  });
};
