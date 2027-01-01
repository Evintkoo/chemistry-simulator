import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { ViewError } from "./ViewError.tsx";

afterEach(cleanup);

it("shows a missing record as a notice with no heading", async () => {
  const error = { code: "not_found" as const, status: 404, traceId: "t1", message: "gone", recoverable: false, issues: [] };
  const view = renderThemed(<ViewError error={error} />);
  await expect.element(page.getByRole("alert")).toBeVisible();
  expect(view.container.textContent).toContain("not_found");
  expect(view.container.querySelector("h1")).toBeNull();
});

it("says that a view could not be read for any other failure", async () => {
  renderThemed(<ViewError error={{ code: "integrity", status: 500, traceId: null, message: "m", recoverable: false, issues: [] }} />);
  await expect.element(page.getByText("This view could not be read")).toBeVisible();
});

it("says that the server is not reachable", async () => {
  renderThemed(<ViewError error={{ code: "network", status: null, traceId: null, message: "m", recoverable: true, issues: [] }} />);
  await expect.element(page.getByText("Server not reachable")).toBeVisible();
});
