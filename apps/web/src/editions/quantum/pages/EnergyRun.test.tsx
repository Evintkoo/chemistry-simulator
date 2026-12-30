import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanupApp } from "../../../app/testdata/app.tsx";
import { renderPage } from "../testdata/renderPage.tsx";
import { live, run } from "../testdata/scf.ts";
import EnergyRun from "./EnergyRun.tsx";

afterEach(cleanupApp);

it("keeps its heading and shows why the files cannot be read", async () => {
  await renderPage(<EnergyRun run={run} live={live} />);
  await expect.element(page.getByRole("heading", { level: 1, name: "Energy" })).toBeVisible();
  await expect.element(page.getByRole("alert").first()).toBeVisible();
});
