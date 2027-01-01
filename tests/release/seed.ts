// Data behind every route of both editions, for the accessibility and crawl specs.
import { api, newProject, settle, submit, unwrap } from "../integration/helpers/api.ts";
import { mdParameters, seedExamples, type Examples } from "../integration/helpers/examples.ts";
import { shipped } from "./compose.ts";

export type Seeded = {
  examples: Examples;
  studies: { materials: string; quantum: string };
  runs: { running: string; interrupted: string };
  routes: string[];
};

async function started(attemptId: string): Promise<void> {
  for (const deadline = Date.now() + 120_000; Date.now() < deadline;) {
    if ((await unwrap(api().getAttempt(attemptId))).state === "running") return;
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error(`attempt ${attemptId} did not start`);
}

/** The recipe of the run `attemptId`. */
export const recipeOf = async (attemptId: string): Promise<string> => (await unwrap(api().getAttempt(attemptId))).recipeId;

async function longRun(projectId: string): Promise<string> {
  const project = await unwrap(api().getProject(projectId));
  const structureId = project.structures[0]!.id;
  const job = await submit(projectId, { structureId, action: "md", seed: 7, parameters: mdParameters(2_000_000), inputs: [] });
  await started(job.attempt.id);
  return job.attempt.id;
}

export async function seedAll(): Promise<Seeded> {
  const examples = await seedExamples();
  const client = api();
  const sweep = await unwrap(client.createStudy({
    projectId: examples.materials.projectId, recipeId: await recipeOf(examples.materials.md), kind: "sweep",
    temperatures: [1], densities: [0.8442], seeds: [1],
  }, { idempotencyKey: `seed-sweep-${Date.now()}` }));
  const scan = await unwrap(client.createStudy({
    projectId: examples.quantum.projectId, recipeId: await recipeOf(examples.quantum.h2), kind: "bond_scan",
    distancesBohr: [1.2, 1.4],
  }, { idempotencyKey: `seed-scan-${Date.now()}` }));
  for (const point of [...sweep.points, ...scan.points]) await settle(point.attempt.id, 300_000);

  // Restarting the engine under a live run leaves a failed one behind; a second long run stays live.
  const interrupted = await longRun(examples.materials.projectId);
  await shipped(["restart", "engine"]);
  await settle(interrupted, 120_000);
  const running = await longRun(examples.materials.projectId);
  const doomed = await newProject("materials", "deleted project");
  await unwrap(client.deleteProject(doomed.id));

  const edition = (name: "materials" | "quantum", pid: string, run: string, study: string) => [
    `/${name}/projects/${pid}`, `/${name}/projects/${pid}/structure`, `/${name}/projects/${pid}/experiments/new`,
    `/${name}/runs/${run}`, `/${name}/compare`, `/${name}/studies/${study}`, `/${name}/reference`,
  ];
  return {
    examples,
    studies: { materials: sweep.id, quantum: scan.id },
    runs: { running, interrupted },
    routes: [
      "/", "/simulations", "/simulations?view=runs", "/simulations?show=deleted", "/compare", "/settings", "/docs",
      "/about",
      ...edition("materials", examples.materials.projectId, examples.materials.md, sweep.id),
      `/materials/runs/${running}`, `/materials/runs/${interrupted}`, `/materials/runs/${examples.materials.cancelledMd}`,
      ...edition("quantum", examples.quantum.projectId, examples.quantum.h2, scan.id),
      `/quantum/runs/${examples.quantum.nonconverged}`,
    ],
  };
}

export async function stopLiveRuns(seeded: Seeded): Promise<void> {
  await api().cancelAttempt(seeded.runs.running);
  await settle(seeded.runs.running, 120_000);
}
