import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { artifactListMd } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { LargeArtifacts } from "./LargeArtifacts.tsx";

afterEach(cleanupApp);

const first = artifactListMd.artifacts[0]!;
const artifact = { ...first, name: "positions.bsar", dtype: null, shape: null, bytes: 4 };

/** The names of the files the page saves while `run` runs. */
async function saved(run: () => Promise<void>): Promise<string[]> {
  const names: string[] = [];
  const note = (e: Event) => {
    const a = e.target as HTMLAnchorElement;
    if (!a.download) return;
    names.push(a.download);
    e.preventDefault();
  };
  document.addEventListener("click", note, true);
  try {
    await run();
  } finally {
    document.removeEventListener("click", note, true);
  }
  return names;
}

it("shows nothing when there is no large artifact", async () => {
  const view = await renderApp(<LargeArtifacts artifacts={[]} url={() => ""} />);
  expect(view.container.querySelector("section")).toBeNull();
});

it("reads an artifact and saves it under its name", async () => {
  const { commands } = await import("vitest/browser");
  const server = await commands.startServer({ "GET /file": [{ status: 200, bytes: [1, 2, 3, 4] }] });
  try {
    await renderApp(<LargeArtifacts artifacts={[artifact]} url={(id, w) => `${server.url}/file?id=${id}&offset=${w.offset}`} />);
    const names = await saved(async () => {
      await page.getByRole("button", { name: "Download positions.bsar" }).click();
      await expect.poll(async () => (await commands.serverRequests(server.id)).length).toBe(1);
      await expect.poll(() => document.querySelector('[aria-label="Reading the artifact"]')).toBeNull();
    });
    expect(names).toEqual(["positions.bsar"]);
    expect((await commands.serverRequests(server.id))[0]!.query.id).toBe(artifact.id);
  } finally {
    await commands.stopServer(server.id);
  }
});

it("says that an artifact could not be read, and saves nothing", async () => {
  await renderApp(<LargeArtifacts artifacts={[artifact]} url={() => "http://127.0.0.1:1/file"} />);
  const names = await saved(async () => {
    await page.getByRole("button", { name: "Download positions.bsar" }).click();
    await expect.element(page.getByText("Request failed")).toBeVisible();
  });
  expect(names).toEqual([]);
});
