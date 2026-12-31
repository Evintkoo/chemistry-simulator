import { afterEach, expect, it } from "vitest";
import { useState } from "react";
import { page } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { useStageHost } from "./StageHost.tsx";

afterEach(cleanup);

function Harness() {
  const host = useStageHost();
  const [second, setSecond] = useState(false);
  const show = host.publish(second ? "Second" : "First");
  const parts = { data: null, empty: second ? "nothing yet, replay" : "nothing yet, live", panel: <button onClick={() => setSecond(true)}>Next</button> };
  // Two different kinds of producer, as the live view and the replay are.
  return <>{second ? <section>{show(parts)}</section> : <div>{show(parts)}</div>}{host.stage(null)}</>;
}

it("keeps the stage mounted while its producer changes", async () => {
  renderThemed(<Harness />);
  await expect.element(page.getByRole("region", { name: "First" })).toBeVisible();
  const before = document.querySelector(".ui-stage-view");
  await page.getByRole("button", { name: "Next" }).click();
  await expect.element(page.getByRole("region", { name: "Second" })).toBeVisible();
  expect(document.querySelector(".ui-stage-view")).toBe(before);
});
