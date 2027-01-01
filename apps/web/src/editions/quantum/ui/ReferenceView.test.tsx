import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { entries } from "../testdata/reference.ts";
import { ReferenceView } from "./ReferenceView.tsx";

afterEach(cleanup);

const props = { error: null, actionError: null, replay: null, onStartTutorial: () => {}, onReload: () => {} };

it("shows passed, failed and not run rows", async () => {
  render(<ReferenceView {...props} entries={entries} />);
  await expect.element(page.getByRole("heading", { level: 1, name: "Reference results" })).toBeVisible();
  for (const status of ["Passed", "Failed", "Not run"]) await expect.element(page.getByText(status, { exact: true })).toBeVisible();
});

it("says when no results are loaded", async () => {
  render(<ReferenceView {...props} entries={[]} />);
  await expect.element(page.getByText("No reference results are loaded for this worker.")).toBeVisible();
});

it("shows why the results cannot be read", async () => {
  render(<ReferenceView {...props} entries={null} error={{ code: "unavailable", status: 503, traceId: "tr", message: "m", recoverable: true, issues: [] }} />);
  await expect.element(page.getByRole("alert")).toBeVisible();
  expect(page.getByText("Loading").query()).toBeNull();
});
