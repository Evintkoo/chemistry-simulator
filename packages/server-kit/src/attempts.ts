import type { AttemptState } from "@bstudio/contracts";
import type { DomainError, Result } from "@bstudio/domain-core/base";
import type { Tx } from "./db.ts";

/** Cancels inside the caller's transaction. A `conflict` means finalizing, terminal or unknown. */
export async function cancelAttempt(tx: Tx, attemptId: string): Promise<Result<AttemptState, DomainError>> {
  const queued = await tx<{ seq: number }[]>`
    update app.attempts set state = 'cancelled', cancel_requested_at = clock_timestamp(), finished_at = clock_timestamp(), seq = seq + 1
     where id = ${attemptId} and state = 'queued' returning seq`;
  if (queued.length === 1) {
    const body = { type: "terminal", state: "cancelled", validity: null, code: null };
    await tx`insert into app.events (attempt_id, seq, kind, body) values (${attemptId}, ${queued[0].seq}, 'terminal', ${tx.json(body)}::jsonb)`;
    return { ok: true, value: "cancelled" };
  }
  const live = await tx<{ state: AttemptState; was: AttemptState }[]>`
    with old as (select id, state from app.attempts where id = ${attemptId} and state in ('starting','running','cancelling') for update)
    update app.attempts a set cancel_requested_at = coalesce(a.cancel_requested_at, clock_timestamp()), state = case when a.state = 'running' then 'cancelling' else a.state end
      from old where a.id = old.id returning a.state, old.state as was`;
  if (live.length === 0) {
    return { ok: false, error: { code: "conflict", message: "the attempt can no longer be cancelled" } };
  }
  if (live[0].was === "running") {
    const body = { type: "phase", phase: "cancelling", state: "cancelling" };
    const [{ seq }] = await tx<{ seq: number }[]>`update app.attempts set seq = seq + 1 where id = ${attemptId} returning seq`;
    await tx`insert into app.events (attempt_id, seq, kind, body) values (${attemptId}, ${seq}, 'phase', ${tx.json(body)}::jsonb)`;
  }
  return { ok: true, value: live[0].state };
}
