import { expect, it } from "vitest";
import { intentKey, sendOnce, settleIntent } from "./intent.ts";
import type { ApiError } from "./problem.ts";

const error = (recoverable: boolean): ApiError =>
  ({ code: "unavailable", status: 503, traceId: "t", message: "m", recoverable, issues: [] });

it("keeps one key per intent until it settles", () => {
  const store = new Map<string, string>();
  const first = intentKey(store, "submit:r1");
  expect(intentKey(store, "submit:r1")).toBe(first);
  expect(intentKey(store, "submit:r2")).not.toBe(first);
  settleIntent(store, "submit:r1");
  expect(intentKey(store, "submit:r1")).not.toBe(first);
});

it("repeats the key after a recoverable failure and settles otherwise", async () => {
  const store = new Map<string, string>();
  const seen: string[] = [];
  const replies = [error(true), null, error(false), null];
  const send = async (key: string) => {
    seen.push(key);
    const e = replies.shift();
    return e ? { ok: false as const, error: e } : { ok: true as const, value: 1 };
  };
  for (let i = 0; i < 4; i += 1) await sendOnce(store, "submit:r1", send);
  expect(seen[1]).toBe(seen[0]);
  expect(seen[2]).not.toBe(seen[1]);
  expect(seen[3]).not.toBe(seen[2]);
});
