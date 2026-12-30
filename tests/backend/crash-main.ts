// The scheduler with a crash point: exits 137 on the n-th time it passes `CRASH_AT=<point>:<n>`.
// Test code, so the production entry point has no switch.
import { main } from "../../apps/scheduler/src/main.ts";

const [point, hit] = (Deno.env.get("CRASH_AT") ?? "").split(":");
let seen = 0;
await main(Deno.env.toObject(), (passed) => {
  if (passed === point && ++seen === Number(hit)) Deno.exit(137);
});
