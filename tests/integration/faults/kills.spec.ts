// K01 to K03: no crash gives a false success. BSTUDIO_SEED repeats a run.
import { randomInt, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { api, newProject, settle, TERMINAL, unwrap } from "../helpers/api.ts";
import { hydrogens } from "../engines/hydrogens.ts";
import { fcc, mdParameters, scfParameters } from "../helpers/examples.ts";
import {
  KILL_TARGETS, killRunValid, killVerdict, type ArtifactRow, type AttemptRow, type ObjectRow, type Trial,
} from "../helpers/judge.ts";
import { engineExec, planNumber, ROOT, stack } from "../helpers/stack.ts";

const PER_TARGET = 25;
const SEED = Number(process.env.BSTUDIO_SEED ?? randomInt(2 ** 31));
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** mulberry32: enough to make a run repeatable from its printed seed. */
function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

type Work = { projectId: string; recipeId: string };

async function prepare(): Promise<Work[]> {
  const materials = (await newProject("materials", "K01")).id;
  const quantum = (await newProject("quantum", "K01")).id;
  const make = async (projectId: string, structure: ReturnType<typeof fcc> | ReturnType<typeof hydrogens>, action: "md" | "scf", parameters: Record<string, unknown>) => {
    const made = await unwrap(api().createStructure(projectId, { source: "inline", structure, parentId: null }));
    const recipe = await unwrap(api().createRecipe(projectId, { structureId: made.id, action, seed: 1, parameters, inputs: [] }));
    return { projectId, recipeId: recipe.id };
  };
  // Long enough, some seconds each, that a kill sent by a docker command still finds the run alive.
  const scf = { ...scfParameters(), basis: { name: "6-31g" } };
  return [await make(materials, fcc(4), "md", mdParameters(30_000)), await make(quantum, hydrogens(20), "scf", scf)];
}

/** A submit without a reply is repeated with the same key. */
async function submitOnce(work: Work, key: string): Promise<string | null> {
  for (let i = 0; i < 100; i++) {
    const reply = await api().submitJob(work.projectId, { recipeId: work.recipeId }, { idempotencyKey: key });
    if (reply.ok) return reply.value.attempt.id;
    if (reply.error.code !== "network" && reply.error.code !== "unavailable") throw new Error(reply.error.message);
    await sleep(300);
  }
  return null;
}

/** Postgres cannot say what was live once it is dead, so the state is read just before the kill. */
async function stateOf(attemptId: string): Promise<string> {
  return (await stack("sql", `select state from app.attempts where id = '${attemptId}'`)).trim();
}

async function healthy(): Promise<void> {
  const deadline = Date.now() + 120_000;
  for (;;) {
    const reply = await api().healthReady();
    if (reply.ok && reply.value.status === "ok" && reply.value.checks.engine) return;
    if (Date.now() > deadline) throw new Error("the stack did not become healthy again");
    await sleep(500);
  }
}

test("K01-K03 100 seeded kills never give false success", async () => {
  console.log(`BSTUDIO_SEED=${SEED}`);
  const random = generator(SEED);
  const works = await prepare();
  const durations = [];
  for (const work of works) {
    let total = 0;
    for (let i = 0; i < 3; i++) {
      const started = Date.now();
      await settle((await submitOnce(work, randomUUID()))!, 120_000);
      total += Date.now() - started;
    }
    durations.push(total / 3);
  }
  console.log(`unkilled durations (ms): ${durations.map(Math.round).join(", ")}`);

  const targets = KILL_TARGETS.flatMap((t) => Array<(typeof KILL_TARGETS)[number]>(PER_TARGET).fill(t));
  for (let i = targets.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [targets[i], targets[j]] = [targets[j], targets[i]];
  }

  const trials: (Trial & { attemptId: string; delayMs: number })[] = [];
  for (const [n, target] of targets.entries()) {
    const which = n % works.length;
    const key = randomUUID();
    const attemptId = (await submitOnce(works[which], key))!;
    const delayMs = Math.floor(random() * 1.2 * durations[which]);
    await sleep(delayMs);
    const before = await stateOf(attemptId);
    let hitLive = !TERMINAL.has(before as never);
    if (target === "worker") {
      // Exit 1: there was no worker process to kill.
      hitLive = await stack("kill", "worker").then(() => hitLive, () => false);
    } else {
      await stack("kill", target);
      await stack("start", target);
    }
    await healthy();
    expect(await submitOnce(works[which], key), "one job per key").toBe(attemptId);
    const last = await settle(attemptId, 300_000);
    trials.push({ target, hitLive, state: last.state, attemptId, delayMs });
    console.log(`trial ${n + 1}: ${target} after ${delayMs} ms, live ${hitLive}, ${last.state}`);
  }

  const rows = async <T>(query: string) => JSON.parse(await stack("sql", `select coalesce(json_agg(x), '[]') from (${query}) x`)) as T[];
  const attempts = await rows<AttemptRow>(`select a.id, a.job_id as "jobId", a.state, r.action,
    convert_from(r.config, 'utf8')::jsonb #>> '{definition,kind}' as definition
    from app.attempts a join app.jobs j on j.id = a.job_id join app.recipe_revisions r on r.id = j.recipe_id`);
  const artifacts = await rows<ArtifactRow>(`select attempt_id as "attemptId", name, sha256 from app.artifacts`);
  const digests = [...new Set(artifacts.map((a) => a.sha256))];
  // Python's hashlib judges the bytes, inside engine where the volume is.
  const script = "import hashlib,json,sys\nout=[]\nfor s in json.load(sys.stdin):\n" +
    " try: a=hashlib.sha256(open('/data/objects/%s/%s'%(s[:2],s),'rb').read()).hexdigest()\n" +
    " except FileNotFoundError: a=None\n out.append({'sha256':s,'actual':a})\nprint(json.dumps(out))";
  const hashed = await engineExec(["python3", "-c", script], { stdin: JSON.stringify(digests) });
  expect(hashed.code).toBe(0);
  const objects = JSON.parse(hashed.stdout) as ObjectRow[];
  expect(objects.length).toBeGreaterThan(0);

  const violations = killVerdict(attempts, artifacts, objects);
  const invalid = killRunValid(trials);
  const dir = join(ROOT, "release", "evidence", planNumber());
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "kills.json"), `${JSON.stringify({ seed: SEED, violations, invalid, trials }, null, 2)}\n`);
  expect(violations).toEqual([]);
  expect(invalid).toEqual([]);

  // F2: one object of a succeeded attempt deleted on the live data is counted once.
  const succeeded = new Set(attempts.filter((a) => a.state === "succeeded").map((a) => a.id));
  const own = artifacts.filter((a) => succeeded.has(a.attemptId));
  const once = own.find((a) => own.filter((b) => b.sha256 === a.sha256).length === 1)!;
  const removed = await engineExec(["rm", `/data/objects/${once.sha256.slice(0, 2)}/${once.sha256}`]);
  expect(removed.code).toBe(0);
  const after = await engineExec(["python3", "-c", script], { stdin: JSON.stringify(digests) });
  expect(killVerdict(attempts, artifacts, JSON.parse(after.stdout) as ObjectRow[])).toHaveLength(1);
});
