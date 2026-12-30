// Removes a deleted project's rows once its 30 days are over. Files go with the next sweep.
import type { Log, Sql } from "@bstudio/server-kit";

/** One due project, in one transaction. False when none is due. */
export async function purgeOne(sql: Sql, log?: Log): Promise<boolean> {
  const purged = await sql.begin(async (tx) => {
    await tx`select set_config('bstudio.purge', 'on', true)`;
    const [due] = await tx<{ id: string }[]>`
      select p.id from app.projects p where p.deleted_at is not null and p.purge_at <= clock_timestamp() and not exists (select 1 from app.attempts a join app.jobs j on j.id = a.job_id
           where j.project_id = p.id and a.state in ('queued','starting','running','cancelling','finalizing')) order by p.purge_at limit 1 for update of p`;
    if (due === undefined) return null;
    const id = due.id;
    await tx`delete from app.exports where attempt_ids && (select coalesce(array_agg(a.id), '{}') from app.attempts a join app.jobs j on j.id = a.job_id where j.project_id = ${id})`;
    await tx`delete from app.comparisons where attempt_ids && (select coalesce(array_agg(a.id), '{}') from app.attempts a join app.jobs j on j.id = a.job_id where j.project_id = ${id})`;
    await tx`delete from app.events where attempt_id in (select a.id from app.attempts a join app.jobs j on j.id = a.job_id where j.project_id = ${id})`;
    await tx`delete from app.artifacts where attempt_id in (select a.id from app.attempts a join app.jobs j on j.id = a.job_id where j.project_id = ${id})`;
    await tx`delete from app.attempts where job_id in (select id from app.jobs where project_id = ${id})`;
    await tx`delete from app.jobs where project_id = ${id}`;
    await tx`delete from app.studies where project_id = ${id}`;
    await tx`delete from app.drafts where project_id = ${id}`;
    await tx`delete from app.recipe_revisions where project_id = ${id}`;
    await tx`delete from app.structure_revisions where project_id = ${id}`;
    await tx`delete from app.projects where id = ${id}`;
    return id;
  });
  if (purged === null) return false;
  log?.({ event: "project_purged", project_id: purged as string });
  return true;
}
