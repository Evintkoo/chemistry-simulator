import { expectTypeOf, it } from "vitest";
import type { SimulationStageProps, StageData } from "./types.ts";

it("names the five kinds of picture", () => {
  expectTypeOf<StageData["kind"]>().toEqualTypeOf<"frame" | "trajectory" | "structure" | "molecule" | "density">();
  expectTypeOf<SimulationStageProps["data"]>().toEqualTypeOf<StageData | null>();
});
