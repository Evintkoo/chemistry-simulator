import { afterEach, expect, it } from "vitest";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { limits } from "../content.ts";
import { ModelLimits } from "./ModelLimits.tsx";

afterEach(cleanup);

it("shows the manifest limitations and the edition limits verbatim", () => {
  const view = renderThemed(<ModelLimits limitations={["generic reduced LJ model"]} />);
  expect(Array.from(view.container.querySelectorAll("li"), (li) => li.textContent)).toEqual(["generic reduced LJ model", ...limits]);
});
