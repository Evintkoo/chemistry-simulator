import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { err, ok } from "@bstudio/domain-core";
import { cleanupApp, renderApp } from "./testdata/app.tsx";
import { useAction, type Action } from "./useAction.ts";

afterEach(cleanupApp);

let action: Action;
function Probe() {
  action = useAction();
  return <p>{action.error?.code ?? "no error"}</p>;
}

it("calls onOk on success and keeps the error otherwise", async () => {
  await renderApp(<Probe />);
  const done: number[] = [];
  await action.run(async () => ok(3), (v) => done.push(v));
  expect(done).toEqual([3]);
  const error = { code: "conflict" as const, status: 409, traceId: null, message: "m", recoverable: false, issues: [] };
  await action.run(async () => err(error), () => done.push(0));
  await expect.element(page.getByText("conflict")).toBeVisible();
  expect(done).toEqual([3]);
  action.reload();
  await expect.element(page.getByText("no error")).toBeVisible();
});
