import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { queueRow } from "../testdata/organisms.ts";
import { RunQueue } from "./RunQueue.tsx";

afterEach(cleanup);

const button = (root: ParentNode, name: string) => [...root.querySelectorAll("button")].find((b) => b.textContent === name);

const calls: string[] = [];
const handlers = {
  onOpen: (id: string) => calls.push(`open ${id}`),
  onCancel: (id: string) => calls.push(`cancel ${id}`),
  onRetry: (id: string) => calls.push(`retry ${id}`),
  onResume: (id: string) => calls.push(`resume ${id}`),
};

test("each control reports the attempt", async () => {
  calls.length = 0;
  const { container } = renderThemed(<RunQueue rows={[queueRow]} {...handlers} />);
  for (const name of ["Open", "Stop", "Run again", "Continue"]) await userEvent.click(button(container, name)!);
  expect(calls).toEqual(["open a1", "cancel a1", "retry a1", "resume a1"]);
});

test("controls that are not allowed are absent", () => {
  const row = { ...queueRow, canCancel: false, canRetry: false, canResume: false };
  const { container } = renderThemed(<RunQueue rows={[row]} {...handlers} />);
  expect([...container.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Open"]);
});

test("names the action in plain words", () => {
  const { container } = renderThemed(<RunQueue rows={[queueRow]} {...handlers} />);
  expect(container.querySelectorAll('[role="cell"]')[1]!.textContent).toBe("Molecular dynamics");
});

test("an action without a plain name is shown as it is", () => {
  const { container } = renderThemed(<RunQueue rows={[{ ...queueRow, action: "dock" }]} {...handlers} />);
  expect(container.querySelectorAll('[role="cell"]')[1]!.textContent).toBe("dock");
});
