import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { study } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import sweep from "./sweep.tsx";

afterEach(cleanupApp);

it("contributes a designer panel and the sweep study", async () => {
  expect(sweep.designerPanel.order).toBe(1);
  expect(sweep.study.kind).toBe("sweep");
  const Panel = sweep.designerPanel.component;
  const View = sweep.study.component;
  await renderApp(<>
    <Panel projectId="p" structureId={null} seed={1} parameters={{ ok: false, error: [] }} />
    <View study={study} />
  </>);
  await expect.element(page.getByRole("region", { name: "Sweep" })).toBeVisible();
});
