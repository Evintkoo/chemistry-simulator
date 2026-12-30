import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { attemptSucceeded, comparison } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { inRouter } from "../pages/testdata/router.tsx";
import feature from "./compare.tsx";

afterEach(cleanupApp);

it("keeps the attempt ids of rdf in order and drops the rest", () => {
  const other = "00000000-0000-4000-8000-000000000007";
  expect(feature.parseCompareExtras({ rdf: `${other},nope,${attemptSucceeded.id}` })).toEqual({ rdf: `${other},${attemptSucceeded.id}` });
  expect(feature.parseCompareExtras({ rdf: "nope" })).toEqual({});
  expect(feature.parseCompareExtras({})).toEqual({});
});

it("renders the content it registers", async () => {
  await renderApp(inRouter(feature.compareContent(comparison)).element);
  await expect.element(page.getByRole("alert")).toBeVisible();
});
