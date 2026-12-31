import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { artifactListMd, attemptSucceeded, study } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp, sent } from "../../../app/testdata/app.tsx";
import { StudySheet, sweepDefaults } from "./StudySheet.tsx";

afterEach(cleanupApp);

const config = { action: "md", seed: 3, initial_temperature: 1, structure: { cell: [5, 5, 5], atoms: { ids: Array(100).fill(1) } } };

it("starts from the run's own temperature and density", () => {
  expect(sweepDefaults(config)).toEqual({ temperatures: "0.6, 0.8, 1, 1.2", densities: "0.8", seeds: "3" });
});

it("starts four runs at four temperatures and goes to the study", async () => {
  const went: string[] = [];
  const app = await renderApp(<StudySheet run={{ ...attemptSucceeded, action: "md" }} asked onStarted={(to) => went.push(to)} />, {
    [`GET /api/v1/attempts/${attemptSucceeded.id}/artifacts`]: [{ status: 200, json: { ...artifactListMd, config } }],
    "POST /api/v1/studies": [{ status: 202, json: study }],
  });
  await expect.element(page.getByRole("textbox", { name: "Starting temperatures" })).toHaveValue("0.6, 0.8, 1, 1.2");
  expect(document.body.textContent).not.toContain("not a number");
  await page.getByRole("button", { name: "Start 4 runs" }).click();
  await expect.poll(() => went, { timeout: 8000 }).toEqual([`/materials/studies/${study.id}`]);
  const [posted] = (await sent(app, "POST", "/api/v1/studies")) as unknown as { body: { temperatures: number[]; densities: number[] } }[];
  expect([posted!.body.temperatures, posted!.body.densities]).toEqual([[0.6, 0.8, 1, 1.2], [0.8]]);
});
