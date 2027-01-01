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

const problem = { type: "about:blank", title: "t", status: 422, code: "unsupported", detail: "d", traceId: "tr", recoverable: false, issues: [] };
const artifacts = `GET /api/v1/attempts/${attemptSucceeded.id}/artifacts`;

it("says that the setup could not be read", async () => {
  await renderApp(<StudySheet run={{ ...attemptSucceeded, action: "md" }} asked onStarted={() => {}} />,
    { [artifacts]: [{ status: 422, json: problem }] });
  await expect.element(page.getByText("The setup of this run could not be read.")).toBeVisible();
});

it("falls back to plain values for a run that says little", () => {
  expect(sweepDefaults({})).toEqual({ temperatures: "0.72, 0.96, 1.2, 1.44", densities: "0.8", seeds: "1" });
});

it("names what is wrong with the values of a sweep", async () => {
  await renderApp(<StudySheet run={{ ...attemptSucceeded, action: "mc" }} asked onStarted={() => {}} />,
    { [artifacts]: [{ status: 200, json: { ...artifactListMd, config } }] });
  await page.getByRole("textbox", { name: "Temperatures" }).fill("-1");
  await expect.element(page.getByRole("alert")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Start 0 runs" })).toHaveAttribute("aria-disabled", "true");
});

it("removes one atom of a relaxation, if it has one", async () => {
  const went: string[] = [];
  const app = await renderApp(<StudySheet run={{ ...attemptSucceeded, action: "relax" }} asked onStarted={(to) => went.push(to)} />, {
    [artifacts]: [{ status: 200, json: { ...artifactListMd, config: { structure: { atoms: { ids: [7, 8] } } } } }],
    "POST /api/v1/studies": [{ status: 202, json: study }],
  });
  await page.getByRole("button", { name: "Start 2 runs" }).click();
  await expect.poll(() => went, { timeout: 8000 }).toEqual([`/materials/studies/${study.id}`]);
  const [posted] = (await sent(app, "POST", "/api/v1/studies")) as unknown as { body: { atomId: number } }[];
  expect(posted!.body.atomId).toBe(7);
  cleanupApp();
  await renderApp(<StudySheet run={{ ...attemptSucceeded, action: "relax" }} asked onStarted={() => {}} />,
    { [artifacts]: [{ status: 200, json: { ...artifactListMd, config: {} } }] });
  await expect.element(page.getByRole("button", { name: "Start 2 runs" })).toHaveAttribute("aria-disabled", "true");
});
