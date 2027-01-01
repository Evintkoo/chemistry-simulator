import { afterEach, expect, it } from "vitest";
import { useState } from "react";
import { page } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { useStageHost } from "./StageHost.tsx";
import type { StageData } from "@bstudio/ui-science";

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

const data: StageData = { kind: "structure", unit: "sigma", cell: null, atoms: [] };

it("shows a start not yet calculated in place of the run's picture, and says over the transport whose it is", async () => {
  function Previewing({ note, transport }: { readonly note?: string; readonly transport: boolean }) {
    const host = useStageHost();
    const parts = { data: null, empty: "none", ...(transport ? { transport: <p>Transport</p> } : {}) };
    return <>{host.publish("Run")(parts)}{host.stage({ data, badge: <span>Preview</span>, note })}</>;
  }
  const view = renderThemed(<Previewing note="These control the run." transport />);
  await expect.element(page.getByText("These control the run.")).toBeVisible();
  await expect.element(page.getByText("Transport")).toBeVisible();
  view.rerender(<Previewing note="These control the run." transport={false} />);
  await expect.poll(() => page.getByText("These control the run.").query()).toBeNull();
});
