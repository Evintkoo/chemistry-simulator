import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { limits, tutorial } from "../content.ts";
import { MaterialsReferenceView } from "./MaterialsReferenceView.tsx";
import { entries } from "./testdata/reference.ts";

afterEach(cleanup);

it("shows pass, fail and not run in words, the tutorial, the limits and the downloads", async () => {
  let started = 0;
  const view = renderThemed(<MaterialsReferenceView entries={entries} downloads={[{ name: "two-particle.extxyz", href: "/x" }]}
    onStartTutorial={() => started++} />);
  const rows = Array.from(view.container.querySelectorAll("tbody tr"), (r) => r.textContent);
  expect(rows.map((t) => ["Passed", "Failed", "Not run"].find((w) => t?.includes(w)))).toEqual(["Passed", "Failed", "Not run"]);
  for (const text of [...limits, ...tutorial.map((s) => s.title)]) expect(view.container.textContent).toContain(text);
  await expect.element(page.getByRole("link", { name: "two-particle.extxyz" })).toHaveAttribute("download", "two-particle.extxyz");
  await page.getByRole("button", { name: "Start tutorial" }).click();
  expect(started).toBe(1);
});

it("says when no results are loaded", () => {
  const view = renderThemed(<MaterialsReferenceView entries={[]} downloads={[]} onStartTutorial={() => {}} />);
  expect(view.container.textContent).toContain("No verification results are loaded.");
});
