import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { ExportDialog } from "./ExportDialog.tsx";

afterEach(cleanup);

const button = (root: ParentNode, name: string) => [...root.querySelectorAll("button")].find((b) => b.textContent === name);

const calls: string[] = [];
const element = (open: boolean, status: "idle" | "running" | "succeeded" = "idle") => (
  <ExportDialog
    open={open}
    attempts={[{ id: "a1", label: "Run 1", selected: true }]}
    status={status}
    sha256="abc"
    href="/exports/e1/download"
    onToggle={(id) => calls.push(`toggle ${id}`)}
    onStart={() => calls.push("start")}
    onClose={() => calls.push("close")}
  />
);

test("toggle, start and close", async () => {
  calls.length = 0;
  const { container } = renderThemed(element(true));
  await userEvent.click(container.querySelector("input")!);
  await userEvent.click(button(container, "Start export")!);
  await userEvent.click(button(container, "Close")!);
  expect(calls).toEqual(["toggle a1", "start", "close"]);
});

test("the link appears only when the export succeeded", () => {
  const r = renderThemed(element(true, "running"));
  expect(r.container.querySelector("a")).toBeNull();
  r.rerender(element(true, "succeeded"));
  expect(r.container.querySelector("a")!.getAttribute("href")).toBe("/exports/e1/download");
});

test("closing returns focus", async () => {
  const opener = document.body.appendChild(document.createElement("button"));
  const r = renderThemed(element(false));
  opener.focus();
  r.rerender(element(true));
  await expect.poll(() => r.container.querySelector("dialog")!.open).toBe(true);
  r.rerender(element(false));
  await expect.poll(() => document.activeElement).toBe(opener);
  opener.remove();
});
