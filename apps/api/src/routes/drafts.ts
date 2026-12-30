import { API_PREFIX, type ProjectDraft, type PutDraftRequest } from "@bstudio/contracts";
import { refuse } from "@bstudio/server-kit";
import { type Ctx, ifMatch, type Mount, uuidParam } from "../app.ts";
import { jsonBody } from "../body.ts";
import { lockProject } from "./projects.ts";

type Row = { body: PutDraftRequest; row_version: number; updated_at: Date };

function reply(c: Ctx, projectId: string, row: Row | undefined) {
  const draft: ProjectDraft = {
    projectId,
    rowVersion: row?.row_version ?? 0,
    updatedAt: row?.updated_at.toISOString() ?? null,
    structure: row?.body.structure ?? null,
    recipe: row?.body.recipe ?? null,
  };
  c.header("ETag", String(draft.rowVersion));
  return c.json(draft);
}

export const drafts: Mount = (app, { sql }) => {
  const path = `${API_PREFIX}/projects/:pid/draft`;

  app.get(path, async (c) => {
    const id = uuidParam(c, "pid");
    const rows = await sql.begin(async (tx) => {
      await lockProject(tx, id, false);
      return await tx<Row[]>`select body, row_version, updated_at from app.drafts where project_id = ${id}`;
    });
    return reply(c, id, (rows as Row[])[0]);
  });

  // Invalid drafts are stored as they are.
  app.put(path, async (c) => {
    const id = uuidParam(c, "pid");
    const version = ifMatch(c);
    const draft = await jsonBody<PutDraftRequest>(c, "put-draft");
    const value = { structure: draft.structure, recipe: draft.recipe };
    let rows: Row[];
    try {
      rows = await sql.begin(async (tx) => {
        await lockProject(tx, id, true);
        return version === 0
          ? await tx<Row[]>`insert into app.drafts (project_id, body) values (${id}, ${tx.json(value as never)}::jsonb)
              on conflict do nothing returning body, row_version, updated_at`
          : await tx<Row[]>`update app.drafts set body = ${tx.json(value as never)}::jsonb, row_version = row_version + 1, updated_at = clock_timestamp()
              where project_id = ${id} and row_version = ${version} returning body, row_version, updated_at`;
      }) as Row[];
    } catch (e) {
      // jsonb text adds spaces and writes numbers in full, so a small request can pass the column check.
      if ((e as { code?: unknown }).code === "23514") refuse("payload_too_large", "the draft is too large");
      throw e;
    }
    if (rows.length === 0) refuse("conflict", "the draft was changed elsewhere");
    return reply(c, id, rows[0]);
  });
};
