import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { Slider } from "./Slider.tsx";

afterEach(cleanup);

test("arrow keys move one step", async () => {
  const seen: number[] = [];
  const { container } = renderThemed(<Slider id="s" label="Frame" value={2} min={0} max={9} step={1} valueText="Frame 2" onChange={(v) => seen.push(v)} />);
  const range = container.querySelector("input")!;
  expect(range.getAttribute("aria-valuetext")).toBe("Frame 2");
  range.focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(seen).toEqual([3]);
});
