import { expect, it } from "vitest";
import { studyTitle, waitingPoint } from "./study.ts";

const point = (id: string, state: string, label: Record<string, number> = {}) =>
  ({ index: 0, label, jobId: id, attempt: { id, state, projectName: "Crystal melting" } });
const study = (kind: string, points: ReturnType<typeof point>[]) => ({ kind, points }) as never;

it("names a study after its simulation and the question it answers", () => {
  const two = [point("a", "succeeded", { temperature: 1, density: 0.8 }), point("b", "succeeded", { temperature: 2, density: 0.8 })];
  expect(studyTitle(study("sweep", two))).toBe("Crystal melting: How does energy change with temperature?");
  const dense = [point("a", "succeeded", { temperature: 1, density: 0.7 }), point("b", "succeeded", { temperature: 1, density: 0.8 })];
  expect(studyTitle(study("sweep", dense))).toBe("Crystal melting: How does energy change with density?");
  expect(studyTitle(study("bond_scan", two))).toBe("Crystal melting: How does energy change with bond length?");
  expect(studyTitle(study("vacancy", two))).toBe("Crystal melting: What does one missing atom cost?");
});

it("asks what a study waits for only while none of its runs is going", () => {
  expect(waitingPoint(study("sweep", [point("a", "succeeded"), point("b", "queued")]))).toBe("b");
  expect(waitingPoint(study("sweep", [point("a", "running"), point("b", "queued")]))).toBeNull();
  expect(waitingPoint(study("sweep", [point("a", "succeeded")]))).toBeNull();
});

it("asks only the question of a study without a run to name it after", () => {
  expect(studyTitle(study("bond_scan", []))).toBe("How does energy change with bond length?");
});
