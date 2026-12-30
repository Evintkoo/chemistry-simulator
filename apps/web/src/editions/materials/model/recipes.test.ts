import { describe, expect, it } from "vitest";
import type { RunConfig } from "@bstudio/contracts";
import { validateRecipe } from "@bstudio/domain-core/recipe";
import { box, common, MATERIALS, SAMPLERS } from "../../../../../../packages/domain-core/src/recipe/fixtures.ts";
import { frozen } from "../../../app/testModules.ts";
import { analyzeInput } from "./recipes.ts";

const mdConfig = frozen({
  ...common, sampler: SAMPLERS.md, schema_version: "1.0", edition: "materials", action: "md", units: "lj_reduced", seed: 5,
  structure: box(2),
}) as unknown as RunConfig;
const definition = frozen({ kind: "rdf", bins: 200, r_max: 3 });

describe("analyzeInput", () => {
  it("keeps the parameters without the sampler and adds the definition", () => {
    const input = analyzeInput(mdConfig, "s1", definition, [{ name: "run", attemptId: "a1" }]);
    expect(input).toEqual({
      structureId: "s1", action: "analyze", seed: 5, parameters: { ...common, definition },
      inputs: [{ name: "run", attemptId: "a1" }],
    });
    expect(input.parameters).not.toHaveProperty("sampler");
    expect(input.parameters.model).toEqual(common.model);
    expect(input.parameters.sampling).toEqual(common.sampling);
  });

  it("passes the submit rules", () => {
    const input = analyzeInput(mdConfig, "s1", definition, [{ name: "run", attemptId: "a1" }]);
    const got = validateRecipe(box(2), input, MATERIALS,
      [{ name: "run", config: mdConfig, sha256: "a".repeat(64), state: "succeeded", validity: "accepted" }]);
    expect(got.ok ? "ok" : got.error.message).toBe("ok");
  });
});
