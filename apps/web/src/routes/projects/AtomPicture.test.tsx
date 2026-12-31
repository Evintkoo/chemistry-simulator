import { afterEach, expect, it } from "vitest";
import { cleanup, render } from "../../../../../packages/ui/src/testdata/render.tsx";
import { EXAMPLES } from "../../features/projects/model/examples.ts";
import { AtomPicture } from "./AtomPicture.tsx";

afterEach(cleanup);

const of = (id: string) => EXAMPLES.find((e) => e.id === id)!.structure();
const circles = (id: string) => [...render(<AtomPicture structure={of(id)} label={id} />).container.querySelectorAll("circle")];

it("draws as many atoms as the molecule has", () => {
  expect([circles("h2").length, circles("water").length, circles("methane").length]).toEqual([2, 3, 5]);
});

it("draws a gas with smaller atoms for its box than a crystal", () => {
  const size = (id: string) => Math.max(...circles(id).map((c) => Number(c.getAttribute("r"))));
  // The front layer of the 256.
  expect(circles("lj-liquid")).toHaveLength(32);
  expect(size("lj-gas")).toBeLessThan(size("lj-liquid") * 0.8);
});

it("shows a plain ring, not a molecule, while the atoms are unknown", () => {
  const { container } = render(<AtomPicture structure={undefined} label="Water" />);
  expect(container.querySelectorAll("circle")).toHaveLength(1);
  expect(container.querySelector("svg")!.getAttribute("aria-label")).toBe("Water, no picture");
});
