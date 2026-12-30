import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanupApp } from "../../../app/testdata/app.tsx";
import { renderPage } from "../testdata/renderPage.tsx";
import Designer from "./Designer.tsx";

afterEach(cleanupApp);

it("keeps its heading and shows why the project cannot be read", async () => {
  await renderPage(<Designer projectId="p" />);
  await expect.element(page.getByRole("heading", { level: 1, name: "Method and basis" })).toBeVisible();
  await expect.element(page.getByRole("alert").first()).toBeVisible();
});
