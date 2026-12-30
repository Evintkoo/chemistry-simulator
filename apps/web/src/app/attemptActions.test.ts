import { expect, it } from "vitest";
import type { AttemptSnapshot, AttemptState } from "@bstudio/contracts";
import { allowedActions, canResume } from "./attemptActions.ts";

it.each<[AttemptState, boolean, boolean]>([
  ["queued", true, false], ["starting", true, false], ["running", true, false], ["cancelling", false, false],
  ["finalizing", false, false], ["succeeded", false, false], ["failed", false, true], ["cancelled", false, true],
  ["interrupted", false, true], ["nonconverged", false, true],
])("%s", (state, cancel, retry) => {
  expect(allowedActions(state)).toEqual({ cancel, retry });
});

it("resumes only a cancelled materials md or mc run", () => {
  const a = (edition: string, action: string, state: string) => ({ edition, action, state }) as AttemptSnapshot;
  expect(canResume(a("materials", "md", "cancelled"))).toBe(true);
  expect(canResume(a("materials", "mc", "cancelled"))).toBe(true);
  expect(canResume(a("materials", "relax", "cancelled"))).toBe(false);
  expect(canResume(a("quantum", "md", "cancelled"))).toBe(false);
  expect(canResume(a("materials", "md", "interrupted"))).toBe(false);
});
