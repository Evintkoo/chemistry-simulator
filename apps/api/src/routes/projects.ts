import {
  API_PREFIX,
  type CreateProjectRequest,
  type Edition,
  type ProjectDetail,
  type ProjectListResponse,
  type ProjectSummary,
  type StudyKind,
  type UpdateProjectRequest,
} from "@bstudio/contracts";
import { cancelAttempt, refuse, type Tx } from "@bstudio/server-kit";
import { type Ctx, ifMatch, isUuid, type Mount, uuidParam } from "../app.ts";
import { jsonBody } from "../body.ts";

type ProjectRow = {
  id: string;
  edition: Edition;
  name: string;
  row_version: number;
  created_at: Date;
  archived_at: Date | null;
  deleted_at: Date | null;
  purge_at: Date | null;
};

const iso = (d: Date | null) => d === null ? null : d.toISOString();

const summary = (r: ProjectRow): ProjectSummary => ({
  id: r.id,
  edition: r.edition,
  name: r.name,
  rowVersion: r.row_version,
  createdAt: r.created_at.toISOString(),
  archivedAt: iso(r.archived_at),
  deletedAt: iso(r.deleted_at),
  purgeAt: iso(r.purge_at),
});

/**
 * Every write to a project's children takes this first, so a delete cannot slip in between. A caller that goes on to
 * update the project row itself asks for that lock at once: two share holders that both update would deadlock.
 */
export async function lockProject(
  tx: Tx,
  id: string,
  write: boolean,
  update = false,
): Promise<{ edition: Edition }> {
  const [row] = await tx<{ edition: Edition; archived_at: Date | null }[]>`
    select edition, archived_at from app.projects where id = ${id} and deleted_at is null
    ${update ? tx`for no key update` : tx`for share`}`;
  if (row === undefined) refuse("not_found", "project not found");
  if (write && row.archived_at !== null) refuse("conflict", "the project is archived");
  return { edition: row.edition };
}

async function detail(tx: Tx, row: ProjectRow): Promise<ProjectDetail> {
  const structures = await tx<
    { id: string; parent_id: string | null; sha256: string; atom_count: number; created_at: Date }[]
  >`select id, parent_id, sha256, atom_count, created_at from app.structure_revisions where project_id = ${row.id} order by created_at, id`;
  const recipes = await tx<
    { id: string; structure_id: string; action: string; config_sha256: string; created_at: Date }[]
  >`select id, structure_id, action, config_sha256, created_at from app.recipe_revisions where project_id = ${row.id} order by created_at, id`;
  const studies = await tx<{ id: string; kind: StudyKind; created_at: Date }[]>`
    select id, kind, created_at from app.studies where project_id = ${row.id} order by created_at, id`;
  return {
    ...summary(row),
    structures: structures.map((s) => ({
      id: s.id,
      parentId: s.parent_id,
      sha256: s.sha256,
      atomCount: s.atom_count,
      createdAt: s.created_at.toISOString(),
    })),
    recipes: recipes.map((r) => ({
      id: r.id,
      structureId: r.structure_id,
      action: r.action,
      configSha256: r.config_sha256,
      createdAt: r.created_at.toISOString(),
    })),
    studies: studies.map((s) => ({ id: s.id, kind: s.kind, createdAt: s.created_at.toISOString() })),
  };
}

function reply(c: Ctx, body: ProjectDetail, status: 200 | 201 = 200) {
  c.header("ETag", String(body.rowVersion));
  return c.json(body, status);
}

const flag = (value: string | undefined): boolean | null => {
  if (value === undefined) return null;
  if (value !== "true" && value !== "false") refuse("validation", "expected true or false");
  return value === "true";
};

// The cursor keeps the database's own text of created_at: a JS Date would lose microseconds.
export const encodeCursor = (at: string, id: string) => btoa(`${at}|${id}`);

export function decodeCursor(cursor: string): { at: string; id: string } {
  let parts: string[] = [];
  try {
    parts = atob(cursor).split("|");
  } catch {
    // refused below
  }
  if (parts.length !== 2 || !/^\d{4}-\d\d-\d\d [\d:.+-]+$/.test(parts[0]) || !isUuid(parts[1])) {
    refuse("validation", "unreadable cursor");
  }
  return { at: parts[0], id: parts[1] };
}

export const projects: Mount = (app, { sql }) => {
  const base = `${API_PREFIX}/projects`;

  app.get(base, async (c) => {
    const { edition, q, cursor, limit: limitText, archived, deleted } = c.req.query();
    if (edition !== undefined && edition !== "materials" && edition !== "quantum") {
      refuse("validation", "unknown edition");
    }
    const limit = limitText === undefined ? 50 : Number(limitText);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) refuse("validation", "limit must be 1 to 100");
    const after = cursor === undefined ? null : decodeCursor(cursor);
    const onlyArchived = flag(archived);
    const rows = await sql<(ProjectRow & { cursor_at: string })[]>`
      select *, created_at::text as cursor_at from app.projects
       where ${flag(deleted) === true ? sql`deleted_at is not null and purge_at > clock_timestamp()` : sql`deleted_at is null`}
         ${edition === undefined ? sql`` : sql`and edition = ${edition}`}
         ${q === undefined ? sql`` : sql`and position(lower(${q}) in lower(name)) > 0`}
         ${onlyArchived === null ? sql`` : onlyArchived ? sql`and archived_at is not null` : sql`and archived_at is null`}
         ${after === null ? sql`` : sql`and (created_at, id) < (${after.at}::text::timestamptz, ${after.id}::uuid)`}
       order by created_at desc, id desc limit ${limit + 1}`;
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return c.json(
      {
        items: page.map(summary),
        nextCursor: rows.length > limit ? encodeCursor(last.cursor_at, last.id) : null,
      } satisfies ProjectListResponse,
    );
  });

  app.post(base, async (c) => {
    const body = await jsonBody<CreateProjectRequest>(c, "create-project");
    const created = await sql.begin(async (tx) => {
      const source = body.duplicateOf;
      if (source !== undefined) {
        if (!isUuid(source)) refuse("not_found", "project not found");
        const from = await lockProject(tx, source, false);
        if (from.edition !== body.edition) refuse("validation", "a duplicate keeps the edition of its source");
      }
      const [row] = await tx<ProjectRow[]>`
        insert into app.projects (edition, name) values (${body.edition}, ${body.name}) returning *`;
      if (source !== undefined) {
        // Structures with their parents, and the recipes that read no other run.
        await tx`
          with src as (select id, uuidv7() as new_id from app.structure_revisions where project_id = ${source}),
          s as (insert into app.structure_revisions (id, project_id, parent_id, sha256, canonical, atom_count, units, original_sha256, original_redistributable, created_at)
            select m.new_id, ${row.id}::uuid, pm.new_id, o.sha256, o.canonical, o.atom_count, o.units, o.original_sha256, o.original_redistributable, o.created_at
              from app.structure_revisions o join src m on m.id = o.id left join src pm on pm.id = o.parent_id returning 1)
          insert into app.recipe_revisions (project_id, structure_id, action, config, config_sha256, inputs, estimate, memory_budget_mib, created_at)
          select ${row.id}::uuid, m.new_id, r.action, r.config, r.config_sha256, r.inputs, r.estimate, r.memory_budget_mib, r.created_at
            from app.recipe_revisions r join src m on m.id = r.structure_id where r.project_id = ${source} and r.inputs = '[]'::jsonb`;
      }
      return await detail(tx, row);
    });
    return reply(c, created as ProjectDetail, 201);
  });

  app.get(`${base}/:pid`, async (c) => {
    const id = uuidParam(c, "pid");
    const found = await sql.begin(async (tx) => {
      const [row] = await tx<ProjectRow[]>`select * from app.projects where id = ${id} and deleted_at is null`;
      if (row === undefined) refuse("not_found", "project not found");
      return await detail(tx, row);
    });
    return reply(c, found as ProjectDetail);
  });

  app.patch(`${base}/:pid`, async (c) => {
    const id = uuidParam(c, "pid");
    const version = ifMatch(c);
    const change = await jsonBody<UpdateProjectRequest>(c, "update-project");
    const updated = await sql.begin(async (tx) => {
      await lockProject(tx, id, false, true);
      const [row] = await tx<ProjectRow[]>`
        update app.projects set name = coalesce(${change.name ?? null}, name), row_version = row_version + 1,
               archived_at = case when ${change.archived ?? null}::boolean is null then archived_at
                                  when ${change.archived ?? null}::boolean then coalesce(archived_at, clock_timestamp()) end
         where id = ${id} and row_version = ${version} and deleted_at is null returning *`;
      if (row === undefined) refuse("conflict", "the project was changed elsewhere");
      return await detail(tx, row);
    });
    return reply(c, updated as ProjectDetail);
  });

  app.delete(`${base}/:pid`, async (c) => {
    const id = uuidParam(c, "pid");
    await sql.begin(async (tx) => {
      const [row] = await tx`
        update app.projects set deleted_at = clock_timestamp(), purge_at = clock_timestamp() + interval '30 days', row_version = row_version + 1
         where id = ${id} and deleted_at is null returning purge_at`;
      if (row === undefined) refuse("not_found", "project not found");
      const live = await tx<{ id: string }[]>`
        select a.id from app.attempts a join app.jobs j on j.id = a.job_id
         where j.project_id = ${id} and a.state in ('queued','starting','running','cancelling') order by a.created_at, a.id`;
      for (const attempt of live) await cancelAttempt(tx, attempt.id);
    });
    return c.body(null, 204);
  });

  app.post(`${base}/:pid/restore`, async (c) => {
    const id = uuidParam(c, "pid");
    const restored = await sql.begin(async (tx) => {
      const [row] = await tx<ProjectRow[]>`
        update app.projects set deleted_at = null, purge_at = null, row_version = row_version + 1
         where id = ${id} and deleted_at is not null and purge_at > clock_timestamp() returning *`;
      if (row === undefined) refuse("conflict", "the project cannot be restored");
      return await detail(tx, row);
    });
    return reply(c, restored as ProjectDetail);
  });
};
