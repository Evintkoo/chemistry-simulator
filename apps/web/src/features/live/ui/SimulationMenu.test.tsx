import { useQuery } from "@tanstack/react-query";
import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { projectDetail } from "../../../../../../tests/web/fixtures.ts";
import { useApi } from "../../../app/providers.tsx";
import { cleanupApp, renderApp, sent } from "../../../app/testdata/app.tsx";
import { projectQuery } from "../../projects/api/queries.ts";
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

// Stands in for the page around the menu, which reads the simulation it belongs to.
function Around({ went }: { readonly went: string[] }) {
  const project = useQuery(projectQuery(useApi(), id));
  return <><p>{project.data?.name}</p><SimulationMenu edition="materials" projectId={id} name="Melt" onNavigate={(to) => went.push(to)} /></>;
}

it("leaves after a delete without reading the deleted simulation again", async () => {
  const went: string[] = [];
  const app = await renderApp(<Around went={went} />, {
    [`GET /api/v1/projects/${id}`]: [{ status: 200, json: projectDetail }],
    [`DELETE /api/v1/projects/${id}`]: [{ status: 204 }],
  });
  await expect.element(page.getByText(projectDetail.name)).toBeVisible();
  await page.getByRole("button", { name: "Actions for Melt" }).click();
  await page.getByText("Delete", { exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect.poll(() => went).toEqual(["/simulations"]);
  expect((await sent(app, "GET", `/api/v1/projects/${id}`)).length).toBe(1);
});

it("lists the other runs above the actions, in the one menu", async () => {
  const picked: string[] = [];
  await renderApp(<SimulationMenu edition="materials" projectId={id} name="Melt" onNavigate={() => {}}
    runs={[{ id: "a", label: "Run 1 · Accepted", onSelect: () => picked.push("a") }, { id: "b", label: "Run 2 · Accepted (shown)" }]} />);
  await page.getByRole("button", { name: "Actions for Melt" }).click();
  await expect.element(page.getByRole("button", { name: "Run 2 · Accepted (shown)" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Rename" })).toBeVisible();
  await page.getByRole("button", { name: "Run 1 · Accepted" }).click();
  expect(picked).toEqual(["a"]);
});

it("duplicates and goes to the copy, ignores an empty name and shows a rename it cannot read for", async () => {
  const went: string[] = [];
  const refused = { status: 422, json: { type: "about:blank", title: "t", status: 422, code: "unsupported", detail: "d", traceId: "tr", recoverable: false, issues: [] } };
  const app = await renderApp(<SimulationMenu edition="materials" projectId={id} name="Melt" onNavigate={(to) => went.push(to)} />, {
    [`GET /api/v1/projects/${id}`]: [refused],
    "POST /api/v1/projects": [{ status: 201, json: projectDetail }],
  });
  const open = () => page.getByRole("button", { name: "Actions for Melt" }).click();
  await open();
  await page.getByText("Duplicate", { exact: true }).click();
  await expect.poll(() => went).toEqual([`/materials/projects/${projectDetail.id}`]);
  await open();
  await page.getByText("Rename", { exact: true }).click();
  await page.getByRole("textbox", { name: "Name" }).fill(" ");
  await userEvent.keyboard("{Enter}");
  expect(await sent(app, "GET", `/api/v1/projects/${id}`)).toEqual([]);
  await page.getByRole("textbox", { name: "Name" }).fill("Cold");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect.element(page.getByText("unsupported")).toBeInTheDocument();
  expect(await sent(app, "PATCH", `/api/v1/projects/${id}`)).toEqual([]);
});
