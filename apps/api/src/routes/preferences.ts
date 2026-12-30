import { API_PREFIX, type PreferencesResponse, type UpdatePreferencesRequest } from "@bstudio/contracts";
import { refuse } from "@bstudio/server-kit";
import { type Ctx, ifMatch, type Mount } from "../app.ts";
import { jsonBody } from "../body.ts";

type Row = { value: Omit<PreferencesResponse, "rowVersion">; row_version: number };

function reply(c: Ctx, row: Row) {
  c.header("ETag", String(row.row_version));
  return c.json({ rowVersion: row.row_version, ...row.value } satisfies PreferencesResponse);
}

export const preferences: Mount = (app, { sql }) => {
  app.get(`${API_PREFIX}/preferences`, async (c) => {
    const [row] = await sql<Row[]>`select value, row_version from app.preferences where id = 1`;
    return reply(c, row);
  });
  app.patch(`${API_PREFIX}/preferences`, async (c) => {
    const version = ifMatch(c);
    const change = await jsonBody<UpdatePreferencesRequest>(c, "update-preferences");
    const [row] = await sql<Row[]>`
      update app.preferences set value = value || ${sql.json({ ...change })}::jsonb, row_version = row_version + 1
       where id = 1 and row_version = ${version} returning value, row_version`;
    if (row === undefined) refuse("conflict", "preferences were changed elsewhere");
    return reply(c, row);
  });
};
