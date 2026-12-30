import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { attemptSucceeded } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { inRouter } from "../pages/testdata/router.tsx";
import feature from "./results.tsx";

afterEach(cleanupApp);

it.each([["md", ["results"]], ["mc", ["results"]], ["analyze", ["analysis"]], ["relax", []]])("views of a %s run", (action, ids) => {
  expect(feature.views({ ...attemptSucceeded, action }).map((v) => v.id)).toEqual(ids);
});

it("keeps attempt ids only", () => {
  expect(feature.parseRunExtras({ rdf: attemptSucceeded.id, msd: "x" })).toEqual({ rdf: attemptSucceeded.id });
});

it.each(["md", "analyze"])("renders the view of a %s run", async (action) => {
  const [view] = feature.views({ ...attemptSucceeded, action });
  await renderApp(inRouter(view!.content).element);
  await expect.element(page.getByRole("alert")).toBeVisible();
});
