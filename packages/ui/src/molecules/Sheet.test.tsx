import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { Sheet } from "./Sheet.tsx";

afterEach(cleanup);

const element = (open: boolean, onClose: () => void) => (
  <Sheet open={open} title="Study" onClose={onClose} footer={<button type="button">Start 4 runs</button>}>
    body
  </Sheet>
);

test("opens as a modal, Escape and Close ask to close, and focus returns", async () => {
  let closes = 0;
  const opener = document.body.appendChild(document.createElement("button"));
  const close = () => (closes += 1);
  const r = renderThemed(element(false, close));
  expect(r.container.textContent).toBe("");
  opener.focus();
  r.rerender(element(true, close));
  const dialog = r.container.querySelector("dialog")!;
  await expect.poll(() => dialog.open).toBe(true);
  expect(dialog.textContent).toContain("Start 4 runs");
  await userEvent.keyboard("{Escape}");
  await userEvent.click([...dialog.querySelectorAll("button")].find((b) => b.textContent === "Close")!);
  expect(closes).toBe(2);
  r.rerender(element(false, close));
  await expect.poll(() => document.activeElement).toBe(opener);
  opener.remove();
});
