import type { AttemptState, Validity } from "@bstudio/contracts";
import { describe, expect, it } from "vitest";
import { isTerminal, lowerValidity, reduceAttempt } from "./attempt.ts";
import type { AttemptInput } from "./attempt.ts";

const STATES: AttemptState[] = ["queued", "starting", "running", "cancelling", "finalizing",
  "succeeded", "failed", "cancelled", "interrupted", "nonconverged"];
const INPUTS: AttemptInput[] = ["claim", "started", "cancel", "worker_succeeded", "worker_nonconverged", "worker_failed",
  "worker_cancelled", "worker_interrupted", "committed", "commit_failed", "restart"];

const LEGAL: Record<string, AttemptState> = {
  "queued claim": "starting", "queued cancel": "cancelled",
  "starting started": "running", "starting cancel": "starting", "starting worker_failed": "failed", "starting restart": "interrupted",
  "running cancel": "cancelling", "running worker_succeeded": "finalizing", "running worker_nonconverged": "nonconverged",
  "running worker_failed": "failed", "running worker_interrupted": "interrupted", "running restart": "interrupted",
  "cancelling cancel": "cancelling", "cancelling worker_succeeded": "cancelled", "cancelling worker_nonconverged": "cancelled",
  "cancelling worker_failed": "cancelled", "cancelling worker_cancelled": "cancelled", "cancelling worker_interrupted": "cancelled",
  "cancelling restart": "cancelled",
  "finalizing committed": "succeeded", "finalizing commit_failed": "failed", "finalizing restart": "interrupted",
};

describe("reduceAttempt", () => {
  it.each(STATES.flatMap((s) => INPUTS.map((i) => [s, i] as const)))("%s + %s", (state, input) => {
    const next = LEGAL[`${state} ${input}`];
    const got = reduceAttempt(state, input);
    if (next === undefined) expect(got).toMatchObject({ ok: false, error: { code: "conflict" } });
    else expect(got).toEqual({ ok: true, value: next });
  });
});

it.each(STATES)("isTerminal(%s)", (state) => {
  expect(isTerminal(state)).toBe(["succeeded", "failed", "cancelled", "interrupted", "nonconverged"].includes(state));
});

it.each<[Validity, Validity, Validity]>([
  ["accepted", "accepted", "accepted"], ["accepted", "partial", "partial"], ["accepted", "invalid", "invalid"],
  ["partial", "accepted", "partial"], ["partial", "partial", "partial"], ["partial", "invalid", "invalid"],
  ["invalid", "accepted", "invalid"], ["invalid", "partial", "invalid"], ["invalid", "invalid", "invalid"],
])("lowerValidity(%s, %s) is %s", (a, b, lower) => {
  expect(lowerValidity(a, b)).toBe(lower);
});
