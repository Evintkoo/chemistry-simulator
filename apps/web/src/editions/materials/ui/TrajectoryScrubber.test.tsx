import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { TrajectoryScrubber, type TrajectoryScrubberProps } from "./TrajectoryScrubber.tsx";

afterEach(cleanup);

const calls: string[] = [];
const props: TrajectoryScrubberProps = {
  count: 160, index: 0, label: { step: "Step 2050", time: "4.1 tau" }, playing: false, state: "ready",
  onSeek: (i) => calls.push(`seek ${i}`), onPlay: () => calls.push("play"), onPause: () => calls.push("pause"),
};

it("plays, pauses and shows the frame, step and time", async () => {
  calls.length = 0;
  const view = renderThemed(<TrajectoryScrubber {...props} />);
  expect(view.container.textContent).toContain("Time 4.1 tau");
  await page.getByRole("button", { name: "Play" }).click();
  view.rerender(<TrajectoryScrubber {...props} playing />);
  await page.getByRole("button", { name: "Pause" }).click();
  expect(calls).toEqual(["play", "pause"]);
  await expect.element(page.getByRole("slider", { name: "Frame" })).toHaveAttribute("aria-valuetext", "Frame 1 of 160, Step 2050");
});

it("shows no time for Monte Carlo", () => {
  const view = renderThemed(<TrajectoryScrubber {...props} label={{ step: "Move 2560", time: null }} />);
  expect(view.container.textContent).not.toContain("Time");
});

it.each([
  ["loading", "Loading frame"],
  ["partial", "Partial: the run did not finish"],
  ["missing", "No stored frames"],
] as const)("states %s in words", (state, words) => {
  expect(renderThemed(<TrajectoryScrubber {...props} state={state} />).container.textContent).toContain(words);
});
