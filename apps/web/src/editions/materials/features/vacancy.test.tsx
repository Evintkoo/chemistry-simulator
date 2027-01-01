import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { attemptNonconverged, attemptRunning, study } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { composeFeatures } from "../feature.ts";
import vacancy from "./vacancy.tsx";

afterEach(cleanupApp);

const live = { series: [], warnings: [], connectivity: { status: "live" as const, lastConfirmedAt: 0 } };
const { module } = composeFeatures({ "./features/vacancy.tsx": { default: vacancy } });

it("adds the relaxation view to relax runs only", () => {
  expect(module.views({ ...attemptNonconverged, action: "relax" }, live).map((v) => v.id)).toEqual(["relaxation"]);
  expect(module.views({ ...attemptNonconverged, action: "md" }, live)).toEqual([]);
});

it("renders every component it registers", async () => {
  const Panel = vacancy.designerPanel.component;
  const View = vacancy.study.component;
  await renderApp(<>
    <Panel projectId="p" structureId={null} seed={1} parameters={{ ok: false, error: [] }} />
    <View study={{ ...study, kind: "vacancy", points: [] }} />
    {module.views({ ...attemptRunning, action: "relax" }, live)[0]!.content}
  </>);
  await expect.element(page.getByText("The study has no pristine point")).toBeVisible();
  await expect.element(page.getByText("The relaxation is shown when the run has finished.")).toBeVisible();
});

it("replays relax runs only", async () => {
  const props = { autoPlay: false, last: null, show: () => <p>staged</p> };
  expect(module.replay!({ ...attemptNonconverged, action: "md" }, props)).toBeNull();
  await renderApp(<>{module.replay!({ ...attemptNonconverged, action: "relax" }, props)}</>);
  await expect.element(page.getByText("staged")).toBeVisible();
});
