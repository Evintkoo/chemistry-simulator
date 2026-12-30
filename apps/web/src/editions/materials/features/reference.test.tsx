import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { inRouter } from "../pages/testdata/router.tsx";
import feature from "./reference.tsx";

afterEach(cleanupApp);

it("registers and renders the reference page", async () => {
  const Page = feature.referencePage;
  await renderApp(inRouter(<Page />).element);
  await expect.element(page.getByRole("button", { name: "Start tutorial" })).toBeVisible();
});
