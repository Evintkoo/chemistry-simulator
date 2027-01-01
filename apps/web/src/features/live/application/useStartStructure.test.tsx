import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { attemptRunning, projectDetail, structureRevision } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { useApi } from "../../../app/providers.tsx";
import { useStartStructure } from "./useStartStructure.ts";

afterEach(cleanupApp);

const summary = projectDetail.structures[0]!;
const run = { ...attemptRunning, projectId: projectDetail.id, recipeId: "r1", resumeOf: null };
const routes = {
  [`GET /api/v1/projects/${projectDetail.id}`]: [{ status: 200, json: { ...projectDetail,
    recipes: [{ id: "r1", structureId: summary.id, action: "md", configSha256: "0".repeat(64), createdAt: summary.createdAt }] } }],
  [`GET /api/v1/structures/${summary.id}`]: [{ status: 200, json: structureRevision }],
};

function Probe({ wanted, resumeOf }: { readonly wanted: boolean; readonly resumeOf: string | null }) {
  const data = useStartStructure(useApi(), { ...run, resumeOf }, wanted);
  return <output aria-label="start">{data === null ? "none" : data.kind}</output>;
}

it("reads the structure the recipe of the run starts from", async () => {
  await renderApp(<Probe wanted resumeOf={null} />, routes);
  await expect.element(page.getByLabelText("start")).toHaveTextContent("structure");
});

it("shows none for a resumed run, which starts from its checkpoint, or when none is wanted", async () => {
  for (const [wanted, resumeOf] of [[true, "a0"], [false, null]] as const) {
    const app = await renderApp(<Probe wanted={wanted} resumeOf={resumeOf} />, routes);
    await expect.element(page.getByLabelText("start")).toHaveTextContent("none");
    expect((await app.requests()).filter((r) => r.path.startsWith("/api/v1/projects"))).toEqual([]);
    await cleanupApp();
  }
});

it("shows none for a run whose recipe the simulation no longer lists", async () => {
  const app = await renderApp(<Probe wanted resumeOf={null} />, {
    [`GET /api/v1/projects/${projectDetail.id}`]: [{ status: 200, json: { ...projectDetail, recipes: [] } }],
  });
  await expect.poll(async () => (await app.requests()).filter((r) => r.path.startsWith("/api/v1/projects")).length).toBe(1);
  await expect.element(page.getByLabelText("start")).toHaveTextContent("none");
  expect((await app.requests()).filter((r) => r.path.startsWith("/api/v1/structures"))).toEqual([]);
});
