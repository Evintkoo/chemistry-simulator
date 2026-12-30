import type { AttemptState } from "@bstudio/contracts";
import type { Tx } from "./db.ts";

export type EventKind = "phase" | "metrics" | "warning" | "terminal";

/** Takes the next seq and stores the event; null (nothing written) when the state has moved. */
export async function appendEvent(
  tx: Tx,
  attemptId: string,
  fromStates: readonly AttemptState[],
  kind: EventKind,
  body: Readonly<Record<string, unknown>>,
): Promise<number | null> {
  const rows = await tx<{ seq: number }[]>`
    with s as (update app.attempts set seq = seq + 1 where id = ${attemptId} and state = any(${[...fromStates]}::text[]) returning id, seq)
    insert into app.events (attempt_id, seq, kind, body) select id, seq, ${kind}, ${tx.json(body as never)}::jsonb from s returning seq`;
  return rows.length === 0 ? null : rows[0].seq;
}
