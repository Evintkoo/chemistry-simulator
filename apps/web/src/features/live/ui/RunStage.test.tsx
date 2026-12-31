import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { RunStage } from "./RunStage.tsx";

afterEach(cleanup);

it("puts the badge, the reason for an empty stage and each part where the run page needs it", async () => {
  const view = renderThemed(<RunStage label="Run" parts={{
    data: null, empty: "Waiting for a free slot.", badge: <span>Queued</span>, setup: <p>Set</p>, results: <p>Verdict</p>, panel: <p>About</p>, arrived: true,
  }} />);
  for (const text of ["Waiting for a free slot.", "Queued", "Set", "Verdict", "About"]) await expect.element(page.getByText(text)).toBeVisible();
  expect(view.container.querySelector(".live-summary")!.hasAttribute("data-arrived")).toBe(true);
});
