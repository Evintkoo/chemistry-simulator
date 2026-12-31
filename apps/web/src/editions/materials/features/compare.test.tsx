import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { attemptSucceeded, comparison } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { inRouter } from "../pages/testdata/router.tsx";
import feature from "./compare.tsx";

afterEach(cleanupApp);

it("keeps the run:analysis pairs of rdf and drops the rest, bare ids included", () => {
  const other = "00000000-0000-4000-8000-000000000009";
  const pair = `${attemptSucceeded.id}:${other}`;
  expect(feature.parseCompareExtras({ rdf: `${pair},nope,${other},${other}:x` })).toEqual({ rdf: pair });
  expect(feature.parseCompareExtras({ rdf: other })).toEqual({});
  expect(feature.parseCompareExtras({})).toEqual({});
});

it("renders the content it registers", async () => {
  await renderApp(inRouter(feature.compareContent(comparison, ["A", "B"])).element);
  await expect.element(page.getByRole("alert")).toBeVisible();
});
