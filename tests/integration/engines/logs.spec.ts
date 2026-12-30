// L01: every program event of app and engine occurs with its fields, and nothing of a user's data does.
import { randomUUID } from "node:crypto";
import { request } from "node:http";
import { expect, test } from "@playwright/test";
import { api, newProject, submit, unwrap } from "../helpers/api.ts";
import { fcc, mdParameters } from "../helpers/examples.ts";
import { logViolations } from "../helpers/judge.ts";
import { baseUrl, stack } from "../helpers/stack.ts";
import { addStructure, files, run } from "./support.ts";

const NAME = "MARKER-7f3a";
// Small enough that the moved atom stays clear of its neighbours.
const COORDINATE = 0.12345678901;
const COMMON = ["ts", "level", "service", "version", "trace_id"];
const EVENTS: Record<string, string[]> = {
  http_request: ["method", "route", "status", "duration_ms"],
  request_refused: ["reason"],
  job_submitted: ["edition", "action"],
  submit_refused: ["edition", "action", "limit"],
  attempt_state: ["from", "to"],
  attempt_terminal: ["from", "to", "outcome", "code", "wall_ms", "rss_peak_mib"],
  scheduler_started: ["slots", "budget_mib", "interrupted_count"],
  engine_registered: ["edition", "engine_version", "digest"],
  artifact_integrity_failed: ["kind", "expected", "actual"],
  sse_open: ["replayed"],
  sse_close: ["reason"],
  migration_applied: ["version", "duration_ms"],
};

test("L01 the live logs", async () => {
  // migration_applied is logged once per database, and a recreated container starts an empty log.
  if (process.env.BSTUDIO_BASE_URL === undefined) {
    await stack("down", "--reset");
    await stack("up");
  }
  const projectId = (await newProject("materials", NAME)).id;
  const structure = fcc(4);
  structure.atoms.positions[0][0] = COORDINATE;
  const structureId = await addStructure(projectId, structure);
  const input = { structureId, action: "md" as const, seed: 9, parameters: mdParameters(1000), inputs: [] };
  const attemptId = await run(projectId, input);
  const jobId = (await unwrap(api().getAttempt(attemptId))).jobId;
  // The stream of a finished run ends by itself.
  await (await fetch(api().eventsUrl(attemptId, 0))).text();
  await new Promise<void>((done, fail) => {
    request(`${baseUrl}/api/v1/projects`, { headers: { Host: "evil.example" } }, (reply) => reply.resume().on("end", done)).on("error", fail).end();
  });

  const positions = (await files(attemptId)).artifacts.find((a) => a.name === "positions.bsar")!;
  await stack("corrupt", positions.sha256);
  await fetch(api().artifactDataUrl(positions.id, 0, positions.shape![0]));

  // The queue fills while nothing is taken from it.
  await stack("stop", "engine");
  try {
    const full = (await newProject("materials", "queue filler")).id;
    const filler = await addStructure(full, fcc(4));
    const recipe = await unwrap(api().createRecipe(full, { ...input, structureId: filler }));
    let refused = 0;
    for (let i = 0; i < 70 && refused === 0; i++) {
      const reply = await api().submitJob(full, { recipeId: recipe.id }, { idempotencyKey: randomUUID() });
      if (!reply.ok) {
        expect(reply.error.code).toBe("queue_full");
        refused += 1;
      }
    }
    expect(refused).toBe(1);
    await unwrap(api().deleteProject(full));
  } finally {
    await stack("start", "engine");
  }
  await submit(projectId, input);

  const lines = (await stack("logs")).split("\n");
  expect(lines.some((l) => l.includes(jobId))).toBe(true);
  const required = Object.fromEntries(Object.entries(EVENTS).map(([event, fields]) => [event, [...COMMON, ...fields]]));
  expect(logViolations(lines, required, [NAME, String(COORDINATE)])).toEqual([]);
});
