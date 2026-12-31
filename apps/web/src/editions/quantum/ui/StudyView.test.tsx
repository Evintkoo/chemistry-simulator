import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { scan } from "../testdata/study.ts";
import { StudyView } from "./StudyView.tsx";

afterEach(cleanup);

const props = { actionError: null, onRetry: () => {}, onDownload: () => {}, onReload: () => {} };

it("has its heading while loading", async () => {
  render(<StudyView {...props} data={{ state: "loading" }} />);
  await expect.element(page.getByRole("heading", { level: 1, name: "Bond scan study" })).toBeVisible();
});

it("retries the attempt of the chosen point", async () => {
  const retried: string[] = [];
  render(<StudyView {...props} data={{ state: "ready", value: scan }} onRetry={(id) => { retried.push(id); }} />);
  await expect.element(page.getByText("Excluded points: 1")).toBeVisible();
  await expect.element(page.getByRole("heading", { level: 1 })).toHaveTextContent("Argon melt: How does energy change with bond length?");
  await userEvent.click(page.getByRole("button", { name: "Retry" }));
  expect(retried).toContain("a4");
});
