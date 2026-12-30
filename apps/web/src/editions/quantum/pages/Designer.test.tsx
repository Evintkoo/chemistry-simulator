import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { projectDetail, projectDraft, structureRevision } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, sent } from "../../../app/testdata/app.tsx";
import { h2Structure } from "../model/starter.ts";
import { renderPage } from "../testdata/renderPage.tsx";
import Designer from "./Designer.tsx";

afterEach(cleanupApp);

it("keeps its heading and shows why the project cannot be read", async () => {
  await renderPage(<Designer projectId="p" />);
  await expect.element(page.getByRole("heading", { level: 1, name: "Method and basis" })).toBeVisible();
  await expect.element(page.getByRole("alert").first()).toBeVisible();
});

const P = projectDetail.id;
const DRAFT = `/api/v1/projects/${P}/draft`;
const clean = { ...projectDraft, structure: null, recipe: null };
const loaded = (recipe: object | null) => ({
  [`GET /api/v1/projects/${P}`]: [{ status: 200, json: projectDetail }],
  [`GET /api/v1/structures/${projectDetail.structures[0]!.id}`]: [{ status: 200, json: { ...structureRevision, structure: h2Structure } }],
  [`GET ${DRAFT}`]: [{ status: 200, json: { ...clean, recipe } }],
  [`PUT ${DRAFT}`]: [{ status: 200, json: { ...clean, rowVersion: clean.rowVersion + 1 } }],
});

it("autosaves the recipe form as the recipe section of the draft", async () => {
  const app = await renderPage(<Designer projectId={P} />, loaded(null));
  await page.getByText("Advanced", { exact: true }).click();
  await userEvent.fill(page.getByRole("textbox", { name: "Seed" }), "7");
  await expect.poll(async () => (await sent(app, "PUT", DRAFT)).length, { timeout: 8000 }).toBe(1);
  const [put] = (await app.requests()).filter((r) => r.method === "PUT");
  expect(put!.body).toMatchObject({ recipe: {
    baseRevisionId: projectDetail.recipes.at(-1)!.id, value: { seed: "7", structureId: structureRevision.id },
  } });
});
