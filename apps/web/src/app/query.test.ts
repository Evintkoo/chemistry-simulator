import { expect, it } from "vitest";
import { unwrap } from "./query.ts";

it("returns the value and throws the ApiError", async () => {
  await expect(unwrap(Promise.resolve({ ok: true as const, value: 3 }))).resolves.toBe(3);
  const error = { code: "conflict" as const, status: 409, traceId: "t", message: "m", recoverable: false, issues: [] };
  await expect(unwrap(Promise.resolve({ ok: false as const, error }))).rejects.toBe(error);
});
