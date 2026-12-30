// Queued attempts written straight into the tables, for tests that run only the scheduler.
import type { ProbeOptions, World } from "./world.ts";

export async function queueRun(world: World, options: ProbeOptions = {}): Promise<string> {
  const seeded = await world.seedProbeRecipe(options);
  const key = crypto.randomUUID();
  const [{ id: jobId }] = await world.sql<{ id: string }[]>`
    insert into app.jobs (project_id, recipe_id, idempotency_key, request_sha256)
    values (${seeded.projectId}, ${seeded.recipeId}, ${key}, ${key}) returning id`;
  const [{ id }] = await world.sql<{ id: string }[]>`
    insert into app.attempts (job_id, attempt_no, seq) values (${jobId}, 1, 0) returning id`;
  return id;
}

export async function states(world: World): Promise<Map<string, { state: string; code: string | null }>> {
  const rows = await world.sql<{ id: string; state: string; code: string | null }[]>`
    select id, state, error_code as code from app.attempts`;
  return new Map(rows.map((r) => [r.id, { state: r.state, code: r.code }]));
}

export async function until(what: string, probe: () => Promise<boolean>, ms = 60_000): Promise<void> {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    if (await probe()) return;
    await new Promise((done) => setTimeout(done, 50));
  }
  throw new Error(`timed out waiting for ${what}`);
}

export const allEnded = (world: World) => async () => {
  const [{ live }] = await world.sql<{ live: number }[]>`select count(*)::int as live from app.attempts
    where state in ('queued','starting','running','cancelling','finalizing')`;
  return live === 0;
};
