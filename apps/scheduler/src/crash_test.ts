import assert from "node:assert/strict";
import { CRASH_POINTS } from "./crash.ts";

Deno.test("the crash points are C01 to C07 in order", () => {
  assert.deepEqual([...CRASH_POINTS], ["C01", "C02", "C03", "C04", "C05", "C06", "C07"]);
});
