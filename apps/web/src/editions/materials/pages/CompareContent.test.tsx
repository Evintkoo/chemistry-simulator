import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { comparison } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { CompareContent } from "./CompareContent.tsx";
import { inRouter } from "./testdata/router.tsx";

afterEach(cleanupApp);

it("shows the error and no number when the runs cannot be read", async () => {
  const app = await renderApp(inRouter(<CompareContent comparison={comparison} names={["A", "B"]} />).element);
  await expect.element(page.getByRole("alert")).toBeVisible();
  expect(app.container.querySelector("[data-value]")).toBeNull();
});
