import { sign } from "./calc.ts";

Deno.test("signs without zero", () => {
  if (sign(3) !== 1 || sign(-2) !== -1) throw new Error("wrong sign");
});
