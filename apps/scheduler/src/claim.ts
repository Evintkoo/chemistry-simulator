// Restart recovery, FIFO claim and the start of an attempt. Each is one compare-and-set on the state.
import type { Engine, Log, Sql } from "@bstudio/server-kit";
import type { LockConn } from "./lock.ts";
import type { Claim } from "./supervisor.ts";

/** Memory the next claim may use. */
export function freeMib(totalMib: number, liveBudgetsMib: readonly number[]): number {
  return Math.max(0, liveBudgetsMib.reduce((free, budget) => free - budget, totalMib));
}

/** Ends every attempt a previous scheduler left live. Returns how many. */
export async function recover(lock: LockConn): Promise<number> {
  const rows = await lock`
    with dead as (update app.attempts set state = case when state = 'cancelling' then 'cancelled' else 'interrupted' end, validity = case when state = 'cancelling' then 'partial' else 'invalid' end,
        error_code = case when state = 'cancelling' then null else 'scheduler_restart' end, finished_at = clock_timestamp(), seq = seq + 1
      where state in ('starting','running','cancelling','finalizing') returning id, seq, state, validity, error_code)
    insert into app.events (attempt_id, seq, kind, body)
    select id, seq, 'terminal', jsonb_build_object('type','terminal','state',state,'validity',validity,'code',error_code) from dead returning attempt_id`;
  return rows.length;
}

type Claimed = { id: string; job_id: string; edition: Claim["edition"]; memory_budget_mib: number };

/**
 * Takes the oldest queued attempt if it fits in `freeMib`; a head that does not fit yet blocks the queue.
 * One larger than `totalMib` can never run: it is failed here and null is returned.
 */
export async function claim(
  lock: LockConn,
  engines: readonly Engine[],
  freeMib: number,
  totalMib: number,
  log?: Log,
): Promise<Claim | null> {
  const materials = engines.find((e) => e.edition === "materials");
  const quantum = engines.find((e) => e.edition === "quantum");
  const editions = engines.map((e) => e.edition as string);
  const rows = await lock<Claimed[]>`
    with head as (select a.id, r.memory_budget_mib, p.edition from app.attempts a join app.jobs j on j.id = a.job_id join app.projects p on p.id = j.project_id join app.recipe_revisions r on r.id = j.recipe_id
       where a.state = 'queued' and p.deleted_at is null and p.edition = any(${editions}::text[]) order by a.created_at, a.id limit 1 for update of a)
    update app.attempts a set state = 'starting', started_at = clock_timestamp(), worker_digest = case head.edition when 'materials' then ${materials?.digest ?? null}::text else ${quantum?.digest ?? null}::text end,
           engine_version = case head.edition when 'materials' then ${materials?.engineVersion ?? null}::text else ${quantum?.engineVersion ?? null}::text end from head where a.id = head.id and (head.memory_budget_mib <= ${freeMib}::int or head.memory_budget_mib > ${totalMib}::int)
    returning a.id, a.job_id, head.edition, head.memory_budget_mib`;
  if (rows.length === 0) return null;
  const [row] = rows;
  if (row.memory_budget_mib > totalMib) {
    const failed = await lock`
      with dead as (update app.attempts set state = 'failed', validity = 'invalid', error_code = 'budget_exceeded', finished_at = clock_timestamp(), seq = seq + 1
         where id = ${row.id} and state = 'starting' returning id, seq)
      insert into app.events (attempt_id, seq, kind, body)
      select id, seq, 'terminal', ${lock.json({ type: "terminal", state: "failed", validity: "invalid", code: "budget_exceeded" })}::jsonb from dead returning attempt_id`;
    if (failed.length > 0) {
      log?.({
        event: "attempt_terminal",
        from: "starting",
        to: "failed",
        outcome: "failed",
        code: "budget_exceeded",
        wall_ms: null,
        rss_peak_mib: null,
        attempt_id: row.id,
        job_id: row.job_id,
      });
    }
    return null;
  }
  return { attemptId: row.id, jobId: row.job_id, edition: row.edition, memoryBudgetMib: row.memory_budget_mib };
}

/** After the inputs are staged, before the spawn. `cancelling`: spawn nothing. `lost`: the row moved on. */
export async function start(sql: Sql, attemptId: string): Promise<"running" | "cancelling" | "lost"> {
  const rows = await sql<{ state: "running" | "cancelling" }[]>`
    update app.attempts set state = case when cancel_requested_at is null then 'running' else 'cancelling' end where id = ${attemptId} and state = 'starting' returning state`;
  return rows.length === 0 ? "lost" : rows[0].state;
}
