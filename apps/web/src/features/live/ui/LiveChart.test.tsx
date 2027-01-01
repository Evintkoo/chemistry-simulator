import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { LiveChart } from "./LiveChart.tsx";

afterEach(cleanup);

const series = [
  { id: "a", label: "Residual", unit: "", values: [1, 0.01] },
  { id: "b", label: "Change", unit: "", values: [0.1, null] },
];

it("names each curve with its newest value and says what its scale is", async () => {
  const view = renderThemed(<LiveChart title="Distance" unit="" series={series} scale="log" note="Getting closer." />);
  await expect.element(page.getByRole("img", { name: "Distance so far, on a scale from 0.01 to 1" })).toBeInTheDocument();
  await expect.element(page.getByText("Distance (powers of ten)")).toBeVisible();
  await expect.element(page.getByText("Getting closer.")).toBeVisible();
  expect([...view.container.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["Residual 0.01", "Change 0.1"]);
});

it("says when there are no values yet", async () => {
  const view = renderThemed(<LiveChart title="Energy" unit="ε" series={[{ id: "a", label: "Total", unit: "ε", values: [null] }]} scale="linear" />);
  await expect.element(page.getByRole("img", { name: "Energy: no values yet" })).toBeInTheDocument();
  expect(view.container.querySelector("li")!.textContent).toBe("—");
  expect([...view.container.querySelectorAll(".live-plot > span")].map((s) => s.textContent)).toEqual(["", ""]);
});
