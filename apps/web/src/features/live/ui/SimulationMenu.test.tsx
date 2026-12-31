import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { projectDetail } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, sent } from "../../../app/testdata/app.tsx";
import { SimulationMenu } from "./SimulationMenu.tsx";

afterEach(cleanupApp);

const id = projectDetail.id;

it("links History to the simulation and renames it with the version it read", async () => {
  const app = await renderApp(<SimulationMenu edition="materials" projectId={id} name="Melt" onNavigate={() => {}} />, {
    [`GET /api/v1/projects/${id}`]: [{ status: 200, json: projectDetail }],
    [`PATCH /api/v1/projects/${id}`]: [{ status: 200, json: { ...projectDetail, name: "Slow melt" } }],
  });
  await page.getByRole("button", { name: "Actions for Melt" }).click();
  await expect.element(page.getByRole("link", { name: "History" })).toHaveAttribute("href", `/materials/projects/${id}?view=history`);
  await page.getByText("Rename", { exact: true }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Slow melt");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect.poll(async () => (await sent(app, "PATCH", `/api/v1/projects/${id}`)).length).toBe(1);
});
