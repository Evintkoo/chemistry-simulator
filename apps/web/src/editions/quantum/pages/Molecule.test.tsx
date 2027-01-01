import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { userEvent } from "vitest/browser";
import { importPreview, projectDetail, projectDraft, structureRevision } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, sent } from "../../../app/testdata/app.tsx";
import { renderPage } from "../testdata/renderPage.tsx";
import Molecule from "./Molecule.tsx";

afterEach(cleanupApp);

it("keeps its heading and shows why the project cannot be read", async () => {
  await renderPage(<Molecule projectId="p" />);
  await expect.element(page.getByRole("heading", { level: 1, name: "Molecule" })).toBeVisible();
  await expect.element(page.getByRole("alert").first()).toBeVisible();
});

const base = `/api/v1/projects/${projectDetail.id}`;
const empty = { ...projectDetail, structures: [], recipes: [] };
const draft = { ...projectDraft, structure: null, recipe: null };

it("imports a file, shows what it holds and commits it", async () => {
  const app = await renderPage(<Molecule projectId={projectDetail.id} />, {
    [`GET ${base}`]: [{ status: 200, json: empty }],
    [`GET ${base}/draft`]: [{ status: 200, json: draft }],
    [`PUT ${base}/draft`]: [{ status: 200, json: draft }],
    [`POST ${base}/imports`]: [{ status: 200, json: importPreview }],
    [`POST ${base}/structures`]: [{ status: 201, json: structureRevision }],
  });
  await userEvent.selectOptions(page.getByRole("combobox", { name: "Units in the file" }), "bohr");
  await page.getByRole("textbox", { name: "Charge of the file" }).fill("0");
  await page.getByRole("textbox", { name: "Multiplicity of the file" }).fill("1");
  await userEvent.upload(document.querySelector<HTMLInputElement>('[aria-label="Import"] input[type="file"]')!, new File(["x"], "h2.xyz"));
  await page.getByRole("button", { name: "Use this structure" }).click();
  await expect.element(page.getByRole("group", { name: "Import preview" })).not.toBeInTheDocument();
  const [post] = (await sent(app, "POST", `${base}/structures`)) as unknown as { body: { source: string; importId: string } }[];
  expect(post!.body).toMatchObject({ source: "import", importId: importPreview.importId });
});

it("says when the draft cannot be saved and saves it when asked again", async () => {
  const problem = { type: "about:blank", title: "t", status: 500, code: "internal", detail: "d", traceId: "tr", recoverable: true, issues: [] };
  const app = await renderPage(<Molecule projectId={projectDetail.id} />, {
    [`GET ${base}`]: [{ status: 200, json: empty }],
    [`GET ${base}/draft`]: [{ status: 200, json: draft }],
    [`PUT ${base}/draft`]: [{ status: 500, json: problem }, { status: 200, json: draft }],
  });
  await page.getByRole("button", { name: "Add nucleus" }).click();
  await page.getByRole("button", { name: "Retry saving" }).click({ timeout: 20_000 });
  await expect.poll(async () => (await sent(app, "PUT", `${base}/draft`)).length).toBe(2);
  await expect.element(page.getByText("The draft could not be saved.")).not.toBeInTheDocument();
}, 60_000);
