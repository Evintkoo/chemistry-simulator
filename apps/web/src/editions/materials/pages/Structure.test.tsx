import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createApi, createClientLog } from "@bstudio/web-client";
import { importPreview, projectDetail, projectDraft, structureRevision } from "../../../../../../tests/web/fixtures.ts";
import type { Routes } from "../../../../../../tests/web/testServer.ts";
import { cleanupApp, renderApp, sent } from "../../../app/testdata/app.tsx";
import { lattice } from "../ui/testdata/lattice.ts";
import { importOptions, Structure, structureActions } from "./Structure.tsx";

afterEach(cleanupApp);

const dead = createApi({
  baseUrl: "http://127.0.0.1:1", fetchImpl: (i, o) => fetch(i, o), log: createClientLog({ level: "info", now: () => 0 }),
  onServerVersion: () => {}, sleep: async () => {},
});

it("sends a cell only when all three edges are given", () => {
  expect(importOptions("a.xyz", ["", "", ""])).toEqual({ options: { format: "xyz", units: "lj_reduced" } });
  expect(importOptions("a.EXTXYZ", ["5", "6", "7"])).toEqual({ options: { format: "extxyz", units: "lj_reduced", cell: [5, 6, 7] } });
  expect(importOptions("a.xyz", ["5", "", "7"])).toHaveProperty("error");
});

it("reports a dead server from every action", async () => {
  const actions = structureActions(dead);
  const options = { format: "xyz" as const, units: "lj_reduced" as const };
  for (const reply of [
    await actions.preview("p", new Blob(["x"]), options),
    await actions.commit("p", lattice(), null),
    await actions.commitImport("p", "i", options, null),
  ]) {
    expect(reply.ok ? "ok" : reply.error.code).toBe("network");
  }
});

it("shows the error state and no structure when the project cannot be read", async () => {
  const problem = { type: "about:blank", title: "t", status: 503, code: "unavailable", detail: "d", traceId: "tr", recoverable: true, issues: [] };
  await renderApp(<Structure projectId="p" />, { "GET /api/v1/projects/p": [{ status: 503, json: problem }] });
  await expect.element(page.getByRole("alert")).toBeVisible();
  expect(document.querySelector("[data-testid=atom-count]")).toBeNull();
});

const P = projectDetail.id;
const DRAFT = `/api/v1/projects/${P}/draft`;
const COMMIT = `/api/v1/projects/${P}/structures`;
const clean = { ...projectDraft, structure: null, recipe: null };
const problem = (status: number, code: string) => ({ status, json: {
  type: "about:blank", title: "t", status, code, detail: "d", traceId: "tr", recoverable: true, issues: [] } });
const routes = (over: Routes = {}): Routes => ({
  [`GET /api/v1/projects/${P}`]: [{ status: 200, json: projectDetail }],
  [`GET /api/v1/structures/${projectDetail.structures[0]!.id}`]: [{ status: 200, json: { ...structureRevision, structure: lattice() } }],
  [`GET ${DRAFT}`]: [{ status: 200, json: clean }],
  [`POST ${COMMIT}`]: [{ status: 200, hang: true }],
  ...over,
});

/** Opens the editor and types into the first coordinate. */
async function edit(text: string, over: Routes = {}) {
  const app = await renderApp(<Structure projectId={P} />, routes(over));
  await expect.element(page.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  const input = app.container.querySelector<HTMLInputElement>(`.ui-geometry input[id$="-x"]`)!;
  await userEvent.fill(page.elementLocator(input), text);
  await userEvent.tab();
  return app;
}

const save = () => page.getByRole("button", { name: "Save", exact: true }).click();
const settle = () => new Promise((resolve) => setTimeout(resolve, 500));

it("does not commit while a field is not a number", async () => {
  const app = await edit("abc");
  await save();
  await userEvent.keyboard("{Control>}s{/Control}");
  await settle();
  expect(await sent(app, "POST", COMMIT)).toHaveLength(0);
});

it("does not commit when sending the last edit finds a draft conflict, nor while it lasts", async () => {
  const app = await edit("0.25", {
    [`PUT ${DRAFT}`]: [problem(409, "conflict")],
    [`GET ${DRAFT}`]: [{ status: 200, json: clean }, { status: 200, json: { ...clean, rowVersion: 7 } }],
  });
  await save();
  await expect.element(page.getByText("The draft was changed elsewhere.")).toBeVisible();
  await save();
  await settle();
  expect(await sent(app, "POST", COMMIT)).toHaveLength(0);
});

it("commits once, however often Save is pressed while it is under way", async () => {
  const app = await edit("0.25", { [`PUT ${DRAFT}`]: [{ status: 200, json: { ...clean, rowVersion: 4 } }] });
  await save();
  await expect.poll(async () => (await sent(app, "POST", COMMIT)).length).toBe(1);
  await save();
  await settle();
  expect(await sent(app, "POST", COMMIT)).toHaveLength(1);
});

const field = (name: string) => page.getByRole("textbox", { name, exact: true });
const click = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).click();
const atoms = (app: { container: HTMLElement }) => app.container.querySelector("[data-testid=atom-count]")?.getAttribute("data-value");
const open = async (over: Routes = {}) => {
  const app = await renderApp(<Structure projectId={P} />, routes({ [`PUT ${DRAFT}`]: [{ status: 200, json: { ...clean, rowVersion: 4 } }], ...over }));
  await expect.element(page.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  return app;
};

it("generates a lattice, refuses bad parameters, and undoes, redoes and deletes atoms", async () => {
  const app = await open();
  await userEvent.fill(field("Density (atoms per σ³)"), "0");
  await click("Generate");
  await expect.element(field("Density (atoms per σ³)")).toHaveAttribute("aria-invalid", "true");
  await userEvent.fill(field("Density (atoms per σ³)"), "abc");
  await click("Generate");
  await userEvent.fill(field("Density (atoms per σ³)"), "0.8");
  await userEvent.fill(field("Replicas x"), "2");
  await userEvent.fill(field("Replicas y"), "2");
  await userEvent.fill(field("Replicas z"), "2");
  await click("Generate");
  await expect.poll(() => atoms(app)).toBe("32");
  await click("Undo");
  await expect.poll(() => atoms(app)).toBe(String(lattice().atoms.ids.length));
  await click("Redo");
  await expect.poll(() => atoms(app)).toBe("32");
  await click("Undo");
  const stage = app.container.querySelector<HTMLElement>(".bsim-stage")!;
  stage.focus();
  await userEvent.keyboard("]");
  await click("Delete atom");
  await expect.poll(() => atoms(app)).toBe(String(lattice().atoms.ids.length - 1));
  await click("Download PNG");
}, 60_000);

it("imports a file: asks for a whole cell, shows the server's refusal, then uses the preview", async () => {
  const IMPORT = `/api/v1/projects/${P}/imports`;
  const app = await open({
    [`POST ${IMPORT}`]: [
      { status: 422, json: { type: "about:blank", title: "t", status: 422, code: "validation", detail: "d", traceId: "tr", recoverable: true,
        issues: [{ path: "/cell", code: "missing", message: "This file needs a cell" }] } },
      { status: 200, json: { ...importPreview, warnings: [{ path: "/atoms", code: "comment_ignored", message: "a comment was ignored" }] } },
    ],
  });
  const give = (name: string) => userEvent.upload(app.container.querySelector<HTMLInputElement>('input[type="file"]')!, new File(["1\n\nA 0 0 0"], name));
  await userEvent.fill(field("Import cell x"), "5");
  await give("a.xyz");
  await expect.poll(() => app.container.querySelector("#import-cell-error")?.textContent ?? "").not.toBe("");
  await userEvent.fill(field("Import cell x"), "");
  await give("a.xyz");
  await expect.element(page.getByText("This file needs a cell").first()).toBeVisible();
  await give("a.xyz");
  await expect.element(page.getByRole("group", { name: "Import preview" })).toBeVisible();
  expect(app.container.textContent).toContain("a comment was ignored");
  await click("Use this structure");
  await expect.poll(async () => (await sent(app, "POST", COMMIT)).length).toBe(1);
}, 60_000);

it("rejects a file of the wrong kind by name", async () => {
  const app = await open();
  const input = app.container.querySelector<HTMLInputElement>('input[type="file"]')!;
  input.removeAttribute("accept");
  await userEvent.upload(input, new File(["x"], "a.txt"));
  await expect.element(page.getByText("Choose an .xyz or .extxyz file.")).toBeVisible();
});

it.each([["Use server draft"], ["Keep mine"]])("settles a draft conflict with %s", async (choice) => {
  const theirs = { ...clean, rowVersion: 7, structure: { baseRevisionId: projectDetail.structures[0]!.id, value: lattice() } };
  await edit("0.25", { [`PUT ${DRAFT}`]: [problem(409, "conflict"), { status: 200, json: { ...clean, rowVersion: 8 } }],
    [`GET ${DRAFT}`]: [{ status: 200, json: clean }, { status: 200, json: theirs }] });
  await save();
  await expect.element(page.getByText("The draft was changed elsewhere.")).toBeVisible();
  await click(choice);
  await expect.poll(() => page.getByText("The draft was changed elsewhere.").query()).toBeNull();
}, 60_000);

it("says the draft could not be saved and saves it again when asked", async () => {
  const app = await edit("0.25", { [`PUT ${DRAFT}`]: [problem(422, "validation"), { status: 200, json: { ...clean, rowVersion: 4 } }] });
  await save();
  await expect.element(page.getByText("The draft could not be saved.")).toBeVisible();
  await click("Retry saving");
  await expect.poll(async () => (await sent(app, "PUT", DRAFT)).length).toBeGreaterThan(1);
}, 60_000);

it("offers a draft made from an older revision, and applies it when asked", async () => {
  const older = lattice();
  const app = await open({ [`GET ${DRAFT}`]: [{ status: 200, json: { ...clean,
    structure: { baseRevisionId: "00000000-0000-4000-8000-0000000000ff", value: { ...older, cell: [9, 9, 9] } } } }] });
  await expect.element(page.getByText("There is a draft made from an older revision.")).toBeVisible();
  await click("Apply the older draft");
  await expect.element(field("Cell x (σ)")).toHaveValue("9");
  expect(atoms(app)).toBe(String(older.atoms.ids.length));
}, 60_000);

it("starts from the saved draft of the shown revision, and reads the project again when asked", async () => {
  const app = await renderApp(<Structure projectId={P} />, routes({
    [`GET /api/v1/projects/${P}`]: [problem(422, "validation"), { status: 200, json: { ...projectDetail, structures: [] } }],
    [`GET ${DRAFT}`]: [{ status: 200, json: { ...clean, structure: { baseRevisionId: null, value: lattice() } } }],
  }));
  await click("Retry");
  await expect.poll(() => atoms(app)).toBe(String(lattice().atoms.ids.length));
  await expect.element(page.getByRole("button", { name: "Delete atom" })).toBeDisabled();
}, 60_000);

const unsupported = { status: 422, json: { type: "about:blank", title: "t", status: 422, code: "unsupported", detail: "d", traceId: "tr", recoverable: true, issues: [] } };

it("commits the structure and starts over on the new revision", async () => {
  const app = await open({ [`POST ${COMMIT}`]: [{ status: 201, json: structureRevision }] });
  await click("Commit revision");
  await expect.poll(async () => (await sent(app, "GET", `/api/v1/projects/${P}`)).length, { timeout: 30_000 }).toBeGreaterThan(1);
}, 60_000);

it("can commit again after the server refused, and shows a refused import", async () => {
  const app = await open({ [`POST ${COMMIT}`]: [unsupported], [`POST /api/v1/projects/${P}/imports`]: [unsupported] });
  await click("Commit revision");
  await expect.element(page.getByRole("alert")).toBeVisible();
  await click("Commit revision");
  await expect.poll(async () => (await sent(app, "POST", COMMIT)).length).toBe(2);
  await userEvent.upload(app.container.querySelector<HTMLInputElement>('input[type="file"]')!, new File(["x"], "a.xyz"));
  await expect.poll(() => app.container.textContent).toContain("unsupported");
}, 60_000);

it("uses an import once, however often it is pressed in one go", async () => {
  const app = await open({ [`POST /api/v1/projects/${P}/imports`]: [{ status: 200, json: importPreview }] });
  await userEvent.upload(app.container.querySelector<HTMLInputElement>('input[type="file"]')!, new File(["x"], "a.xyz"));
  await expect.element(page.getByRole("group", { name: "Import preview" })).toBeVisible();
  const use = page.getByRole("button", { name: "Use this structure" }).element() as HTMLButtonElement;
  use.click();
  use.click();
  await expect.poll(async () => (await sent(app, "POST", COMMIT)).length).toBe(1);
  await settle();
  expect(await sent(app, "POST", COMMIT)).toHaveLength(1);
}, 60_000);

it("refuses a lattice with too many atoms, and does nothing on an undo with no history", async () => {
  const app = await open();
  for (const axis of ["x", "y", "z"]) await userEvent.fill(field(`Replicas ${axis}`), "100");
  await click("Generate");
  await expect.poll(() => app.container.textContent).toContain("are allowed");
  const table = app.container.querySelector<HTMLInputElement>(".ui-geometry input")!;
  table.focus();
  await userEvent.keyboard("{Control>}z{/Control}");
  expect(atoms(app)).toBe(String(lattice().atoms.ids.length));
  expect(await sent(app, "PUT", DRAFT)).toHaveLength(0);
}, 60_000);

it("refuses to commit two atoms in one place", async () => {
  const app = await open();
  for (const axis of ["y", "z"]) {
    await userEvent.fill(page.elementLocator(app.container.querySelector<HTMLInputElement>(`.ui-geometry input[id$="2-${axis}"]`)!), "0");
  }
  await userEvent.tab();
  await click("Commit revision");
  await expect.element(page.getByRole("list", { name: "Problems" })).toBeVisible();
  expect(await sent(app, "POST", COMMIT)).toHaveLength(0);
}, 60_000);

it("takes the committed structure when the server's draft holds none", async () => {
  await edit("0.25", { [`PUT ${DRAFT}`]: [problem(409, "conflict")],
    [`GET ${DRAFT}`]: [{ status: 200, json: clean }, { status: 200, json: { ...clean, rowVersion: 7 } }] });
  await save();
  await click("Use server draft");
  await expect.element(field("Cell x (σ)")).toHaveValue(String(lattice().cell[0]));
}, 60_000);

it("has nothing to take, delete or draw in a project without a structure", async () => {
  await renderApp(<Structure projectId={P} />, routes({
    [`GET /api/v1/projects/${P}`]: [{ status: 200, json: { ...projectDetail, structures: [] } }],
    [`PUT ${DRAFT}`]: [problem(409, "conflict")],
    [`GET ${DRAFT}`]: [{ status: 200, json: clean }, { status: 200, json: { ...clean, rowVersion: 7 } }],
  }));
  await click("Generate");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await click("Use server draft");
  await expect.element(page.getByText("No structure yet. Generate a lattice or import a file.")).toBeVisible();
}, 60_000);

it("refuses a density that gives no finite box, and draws a structure that was never committed", async () => {
  const app = await renderApp(<Structure projectId={P} />, routes({
    [`GET /api/v1/projects/${P}`]: [{ status: 200, json: { ...projectDetail, structures: [] } }],
    [`PUT ${DRAFT}`]: [{ status: 200, json: { ...clean, rowVersion: 4 } }],
  }));
  await userEvent.fill(field("Density (atoms per σ³)"), "5e-324");
  await click("Generate");
  await expect.poll(() => app.container.textContent).toContain("no finite cell");
  // Nothing is drawn yet: there is no picture to save.
  await click("Download PNG");
  await userEvent.fill(field("Density (atoms per σ³)"), "0.8");
  await click("Generate");
  const png = [...app.container.querySelectorAll("button")].find((b) => b.textContent === "Download PNG")!;
  png.click();
  await expect.poll(() => app.container.querySelector("canvas")).not.toBeNull();
  await click("Download PNG");
}, 60_000);
