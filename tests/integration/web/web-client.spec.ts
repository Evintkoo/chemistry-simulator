// W06-01: the client against the real API.
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createApi, createClientLog } from "@bstudio/web-client";
import { api, newProject, unwrap } from "../helpers/api.ts";
import { fcc, mdParameters } from "../helpers/examples.ts";
import { baseUrl } from "../helpers/stack.ts";

test("W06-01 client submits once per intent", async () => {
  const project = await newProject("materials", "W06-01");
  const structure = await unwrap(api().createStructure(project.id, { source: "inline", structure: fcc(4), parentId: null }));
  const recipe = await unwrap(api().createRecipe(project.id, { structureId: structure.id, action: "md", seed: 1, parameters: mdParameters(1000), inputs: [] }));
  const jobs = async () => (await unwrap(api().listJobs({ projectId: project.id }))).items.length;
  const before = await jobs();
  const key = { idempotencyKey: randomUUID() };
  const first = await unwrap(api().submitJob(project.id, { recipeId: recipe.id }, key));
  const second = await unwrap(api().submitJob(project.id, { recipeId: recipe.id }, key));
  expect(second.attempt.id).toBe(first.attempt.id);
  expect(await jobs()).toBe(before + 1);

  const versions: string[] = [];
  const statuses: (string | null)[] = [];
  const counted = createApi({
    baseUrl,
    fetchImpl: async (input, init) => {
      const reply = await fetch(input, init);
      statuses.push(reply.headers.get("x-app-version"));
      return reply;
    },
    log: createClientLog({ level: "info", now: Date.now }),
    onServerVersion: (v) => versions.push(v),
  });
  const unknown = await counted.getProject(randomUUID());
  expect(unknown.ok ? null : unknown.error.code).toBe("not_found");
  await unwrap(counted.getProject(project.id));
  expect(statuses).toEqual(["dev", "dev"]);
  expect(versions).toEqual(["dev", "dev"]);
});
