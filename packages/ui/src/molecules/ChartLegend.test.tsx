import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { ChartLegend } from "./ChartLegend.tsx";

afterEach(cleanup);

test("click toggles and visibility is pressed", async () => {
  const seen: string[] = [];
  const { container } = renderThemed(<ChartLegend items={[{ id: "e", label: "E", color: "#000000", visible: true }]} onToggle={(id) => seen.push(id)} />);
  const b = container.querySelector("button")!;
  expect(b.getAttribute("aria-pressed")).toBe("true");
  await userEvent.click(b);
  expect(seen).toEqual(["e"]);
});
