import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { RelaxViewport } from "./RelaxViewport.tsx";

afterEach(cleanup);

it("labels the view and offers a PNG", async () => {
  renderThemed(<RelaxViewport validity="accepted" label="Vacancy final geometry" cell={{ x: 4, y: 4, z: 4 }} onPng={() => {}}
    frame={{ ids: Uint32Array.from([2]), positions: Float64Array.from([1, 1, 1]) }} />);
  await expect.element(page.getByRole("button", { name: "Download PNG" })).toBeVisible();
});
