import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../packages/ui/src/testdata/render.tsx";
import { CompareChoice } from "./CompareChoice.tsx";

afterEach(cleanup);

it("offers to compare within the kinds that are there", async () => {
  const view = render(<CompareChoice editions={new Set(["quantum"])} />);
  await expect.element(page.getByRole("link", { name: "Compare molecules" })).toHaveAttribute("href", "/quantum/compare");
  expect(view.container.querySelectorAll("li")).toHaveLength(1);
  view.rerender(<CompareChoice editions={new Set(["materials", "quantum"])} />);
  await expect.element(page.getByRole("link", { name: "Compare atoms in a box" })).toHaveAttribute("href", "/materials/compare");
});
