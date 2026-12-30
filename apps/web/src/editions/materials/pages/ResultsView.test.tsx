import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { attemptSucceeded } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { AnalysisRunView, ResultsView } from "./ResultsView.tsx";
import { inRouter } from "./testdata/router.tsx";

afterEach(cleanupApp);

it.each([
  ["results", ResultsView],
  ["analysis", AnalysisRunView],
])("%s shows the error and no number when the artifacts cannot be read", async (_, View) => {
  const { element } = inRouter(<View run={attemptSucceeded} />);
  const app = await renderApp(element);
  await expect.element(page.getByRole("alert")).toBeVisible();
  expect(app.container.querySelector("[data-value]")).toBeNull();
});
