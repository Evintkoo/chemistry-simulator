import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { TrajectoryScrubber, type TrajectoryScrubberProps } from "./TrajectoryScrubber.tsx";

afterEach(cleanup);

const calls: string[] = [];
const props: TrajectoryScrubberProps = {
  count: 160, index: 0, playing: false, state: "ready",
  onSeek: (i) => calls.push(`seek ${i}`), onPlay: () => calls.push("play"), onPause: () => calls.push("pause"),
};

it("plays, pauses and names the frame once", async () => {
  calls.length = 0;
  const view = renderThemed(<TrajectoryScrubber {...props} />);
  expect(view.container.textContent).toBe("PlayFrameFrame 1 of 160");
  await page.getByRole("button", { name: "Play" }).click();
  view.rerender(<TrajectoryScrubber {...props} playing />);
  await page.getByRole("button", { name: "Pause" }).click();
  expect(calls).toEqual(["play", "pause"]);
  await expect.element(page.getByRole("slider", { name: "Frame" })).toHaveAttribute("aria-valuetext", "Frame 1 of 160");
});

it("starts again from the first frame when the last one is shown", async () => {
  calls.length = 0;
  renderThemed(<TrajectoryScrubber {...props} index={159}><button type="button">Save</button></TrajectoryScrubber>);
  await page.getByRole("button", { name: "Play" }).click();
  expect(calls).toEqual(["seek 0", "play"]);
  await expect.element(page.getByRole("button", { name: "Save" })).toBeVisible();
});

it.each([
  ["loading", "Loading frame"],
  ["partial", "Partial: the run did not finish"],
  ["missing", "No stored frames"],
] as const)("states %s in words", (state, words) => {
  expect(renderThemed(<TrajectoryScrubber {...props} state={state} />).container.textContent).toContain(words);
});
