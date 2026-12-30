import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanupApp } from "../../../app/testdata/app.tsx";
import { renderPage } from "../testdata/renderPage.tsx";
import Molecule from "./Molecule.tsx";

afterEach(cleanupApp);

it("keeps its heading and shows why the project cannot be read", async () => {
  await renderPage(<Molecule projectId="p" />);
  await expect.element(page.getByRole("heading", { level: 1, name: "Molecule" })).toBeVisible();
  await expect.element(page.getByRole("alert").first()).toBeVisible();
});
