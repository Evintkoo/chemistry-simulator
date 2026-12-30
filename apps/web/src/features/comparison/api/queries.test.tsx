import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { comparison } from "../../../../../../tests/web/fixtures.ts";
import { useApi } from "../../../app/providers.tsx";
import { cleanupApp, renderApp, sent } from "../../../app/testdata/app.tsx";
import { useComparison, type Comparison } from "./queries.ts";

afterEach(cleanupApp);

let held: Comparison;
function Probe() {
  held = useComparison(useApi());
  return <p>{held.result?.id ?? "none"}</p>;
}

it("posts the ids and the choice, and clears", async () => {
  const app = await renderApp(<Probe />, { "POST /api/v1/comparisons": [{ status: 201, json: comparison }] });
  await held.compare(["a", "b"], true);
  await expect.element(page.getByText(comparison.id)).toBeVisible();
  expect((await sent(app, "POST", "/api/v1/comparisons"))[0]).toMatchObject({ body: { attemptIds: ["a", "b"], allowModelDifference: true } });
  held.clear();
  await expect.element(page.getByText("none")).toBeVisible();
});

it("ignores a reply for a selection that was changed meanwhile", async () => {
  await renderApp(<Probe />, { "POST /api/v1/comparisons": [{ status: 201, json: comparison }] });
  const late = held.compare(["a", "b"], false);
  held.clear();
  await late;
  await new Promise((resolve) => setTimeout(resolve, 100));
  await expect.element(page.getByText("none")).toBeVisible();
});
