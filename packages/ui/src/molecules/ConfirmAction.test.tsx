import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { ConfirmAction } from "./ConfirmAction.tsx";

afterEach(cleanup);

test("Escape returns focus without confirming", async () => {
  let confirms = 0;
  const { container } = renderThemed(<ConfirmAction label="Delete" title="Delete project?" body="b" onConfirm={() => (confirms += 1)} />);
  const trigger = container.querySelector("button")!;
  trigger.focus();
  await userEvent.keyboard("{Enter}");
  expect(container.querySelector("dialog")!.open).toBe(true);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => container.querySelector("dialog")!.open).toBe(false);
  expect(document.activeElement).toBe(trigger);
  expect(confirms).toBe(0);
});

test("confirm calls once", async () => {
  let confirms = 0;
  const { container } = renderThemed(<ConfirmAction label="Delete" title="t" body="b" onConfirm={() => (confirms += 1)} />);
  await userEvent.click(container.querySelector("button")!);
  const buttons = container.querySelectorAll("dialog button");
  await userEvent.click(buttons[buttons.length - 1]!);
  expect(confirms).toBe(1);
});

test("disabled shows the reason", () => {
  const { container } = renderThemed(<ConfirmAction label="Delete" title="t" body="b" disabled disabledReason="A run is active" onConfirm={() => {}} />);
  expect(container.textContent).toContain("A run is active");
});

test("Cancel closes the dialog without confirming", async () => {
  let confirms = 0;
  const { container } = renderThemed(<ConfirmAction label="Delete" title="t" body="b" onConfirm={() => (confirms += 1)} />);
  await userEvent.click(container.querySelector("button")!);
  await userEvent.click(container.querySelector("dialog button")!);
  expect(container.querySelector("dialog")!.open).toBe(false);
  expect(confirms).toBe(0);
});
