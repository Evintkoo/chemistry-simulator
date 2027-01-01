import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { StoredCharts } from "./StoredCharts.tsx";

afterEach(cleanup);

const column = (id: string, values: number[]) => ({ id, label: id, unit: "", values });
const table = { x: column("step", [0, 10, 20]), y: [column("total", [3, 3, 3]), column("temperature", [1, 2, 1])] };

it("marks the step on the stage and asks to go where the curve is pressed", async () => {
  const sought: number[] = [];
  renderThemed(<div style={{ width: 300 }}><StoredCharts action="md" table={table} step={10} onSeek={(s) => sought.push(s)} /></div>);
  expect(document.querySelectorAll(".live-playhead")).toHaveLength(2);
  expect(document.querySelector(".live-playhead")!.getAttribute("x1")).toBe("50");
  await userEvent.click(page.getByRole("img", { name: /^Temperature/ }), { position: { x: 1, y: 5 } });
  expect(sought).toEqual([0]);
});

it("draws no panel for a run without curves, and no mark where there is no stage to follow", () => {
  const none = renderThemed(<StoredCharts action="field" table={table} />);
  expect(none.container.querySelector(".live-charts")).toBeNull();
  none.unmount();
  const still = renderThemed(<StoredCharts action="md" table={table} />);
  expect(still.container.querySelectorAll(".live-chart")).toHaveLength(2);
  expect(still.container.querySelector(".live-playhead, [data-seek]")).toBeNull();
});
