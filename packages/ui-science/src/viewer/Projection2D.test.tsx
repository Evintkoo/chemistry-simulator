import { afterEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../../../ui/src/testdata/render.tsx";
import { Projection2D } from "./Projection2D.tsx";
import { atom, scene } from "./testdata/atoms.ts";

afterEach(cleanup);

it("draws each atom on the chosen plane and selects by click", async () => {
  const picked: (readonly number[])[] = [];
  const { container } = renderThemed(
    <Projection2D label="Structure" scene={scene([atom(4, [1, 2, 3])])} selectedIds={[]} onSelect={(ids) => picked.push(ids)} />,
  );
  const circle = () => container.querySelector("circle")!;
  expect([circle().getAttribute("cx"), circle().getAttribute("cy")]).toEqual(["1", "-2"]);
  await userEvent.selectOptions(container.querySelector("select")!, "yz");
  expect([circle().getAttribute("cx"), circle().getAttribute("cy")]).toEqual(["2", "-3"]);
  await userEvent.click(circle());
  expect(picked).toEqual([[4]]);
});
