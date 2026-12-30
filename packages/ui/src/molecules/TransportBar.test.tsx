import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { TransportBar } from "./TransportBar.tsx";

afterEach(cleanup);

test("pause, play, speed and scrub report their intent", async () => {
  const calls: unknown[] = [];
  const speed = { value: "1", options: [{ value: "1", label: "1x" }, { value: "0", label: "Full speed" }], onChange: (v: string) => calls.push(v) };
  const bar = (paused: boolean) => (
    <TransportBar paused={paused} onPausedChange={(v) => calls.push(v)} speed={speed}
      scrubber={{ value: 2, max: 9, valueText: "Frame 3 of 10", onChange: (v) => calls.push(v) }} />
  );
  const r = renderThemed(bar(false));
  const play = () => r.container.querySelector("button")!;
  expect(play().textContent).toBe("Pause");
  await userEvent.click(play());
  r.rerender(bar(true));
  expect(play().textContent).toBe("Play");
  await userEvent.click(play());
  await userEvent.click(r.container.querySelectorAll(".ui-segments input")[1]!);
  r.container.querySelector<HTMLInputElement>('input[type="range"]')!.focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(calls).toEqual([true, false, "0", 3]);
});

test("a live run shows progress, unknown or known", () => {
  const r = renderThemed(<TransportBar paused={false} onPausedChange={() => {}} progress={null} />);
  const bar = () => r.container.querySelector('[role="progressbar"]')!;
  expect(bar().hasAttribute("aria-valuenow")).toBe(false);
  r.rerender(<TransportBar paused={false} onPausedChange={() => {}} progress={0.5} />);
  expect(bar().getAttribute("aria-valuenow")).toBe("0.5");
});
