import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { attemptSucceeded } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { inRouter } from "../pages/testdata/router.tsx";
import feature from "./trajectory.tsx";

afterEach(cleanupApp);

it.each(["md", "mc"])("adds the trajectory view to a %s run", (action) => {
  expect(feature.views({ ...attemptSucceeded, action }).map((v) => v.id)).toEqual(["trajectory"]);
});

it("adds nothing to another action", () => {
  expect(feature.views({ ...attemptSucceeded, action: "relax" })).toEqual([]);
});

it("keeps only valid search keys", () => {
  expect(feature.parseRunExtras({ unwrap: "true", mode: "minimum_image" })).toEqual({ unwrap: true, mode: "minimum_image" });
  expect(feature.parseRunExtras({ unwrap: "yes", mode: "manhattan", other: 1 })).toEqual({});
});

it("renders the view it registers", async () => {
  const [view] = feature.views({ ...attemptSucceeded, action: "md" });
  const { element } = inRouter(view!.content);
  await renderApp(element);
  await expect.element(page.getByRole("alert")).toBeVisible();
});

it("replays md and mc runs only", async () => {
  const props = { autoPlay: false, last: null, show: () => <p>staged</p> };
  expect(feature.replay({ ...attemptSucceeded, action: "relax" }, props)).toBeNull();
  await renderApp(<>{feature.replay({ ...attemptSucceeded, action: "mc" }, props)}</>);
  await expect.element(page.getByText("staged")).toBeVisible();
});
