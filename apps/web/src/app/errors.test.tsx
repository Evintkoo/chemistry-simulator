import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../packages/ui/src/testdata/render.tsx";
import { PageError, RouteEmpty, RouteError, RoutePending } from "./errors.tsx";

afterEach(cleanup);
const error = (code: "forbidden" | "not_found" | "integrity") =>
  ({ code, status: 500, traceId: "tr1", message: "m", recoverable: false, issues: [] });

it("shows its own notice for forbidden and the NotFound page for not_found", async () => {
  const view = render(<RouteError error={error("forbidden")} />);
  await expect.element(page.getByText("Not allowed")).toBeVisible();
  view.rerender(<RouteError error={error("not_found")} />);
  await expect.element(page.getByText("Page not found")).toBeVisible();
});

it("renders pending, error and empty states", async () => {
  render(<><RoutePending /><RouteError error={error("integrity")} /><RouteEmpty title="Nothing" body="Not yet." /></>);
  await expect.element(page.getByText("Loading")).toBeInTheDocument();
  await expect.element(page.getByText("integrity")).toBeVisible();
  await expect.element(page.getByText("tr1")).toBeVisible();
  await expect.element(page.getByText("Nothing")).toBeVisible();
});

it("keeps the heading of a page that cannot be read, unless the thing does not exist", async () => {
  const view = render(<PageError heading="Run" error={error("integrity")} />);
  await expect.element(page.getByRole("heading", { level: 1, name: "Run" })).toBeVisible();
  view.rerender(<PageError heading="Run" error={error("not_found")} />);
  await expect.element(page.getByText("Page not found")).toBeVisible();
});
