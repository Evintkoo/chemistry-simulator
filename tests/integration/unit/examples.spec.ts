import { afterAll, beforeAll, expect, test } from "vitest";
import { api, unwrap } from "../helpers/api.ts";
import { seedExamples } from "../helpers/examples.ts";
import { stack } from "../helpers/stack.ts";

beforeAll(() => stack("up").then(() => {}));
afterAll(() => stack("down", "--reset").then(() => {}));

test("every example run exists in its expected state", async () => {
  const { materials, quantum } = await seedExamples();
  const { projectId: materialsProject, ...materialsRuns } = materials;
  const { projectId: quantumProject, ...quantumRuns } = quantum;
  expect(materialsProject).not.toBe(quantumProject);
  const runs = [...Object.entries(materialsRuns), ...Object.entries(quantumRuns)];
  expect(runs).toHaveLength(12);
  expect(new Set(runs.map(([, id]) => id)).size).toBe(12);
  const expected: Record<string, string> = { cancelledMd: "cancelled", nonconverged: "nonconverged" };
  for (const [name, id] of runs) {
    expect((await unwrap(api().getAttempt(id))).state, name).toBe(expected[name] ?? "succeeded");
  }
});
