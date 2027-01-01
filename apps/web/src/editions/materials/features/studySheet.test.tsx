import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { attemptSucceeded } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { composeFeatures } from "../feature.ts";
import studySheet from "./studySheet.tsx";

afterEach(cleanupApp);

const { module } = composeFeatures({ "./features/studySheet.tsx": { default: studySheet } });

it.each(["analyze", "scf", "field"])("offers no study of a %s run", (action) => {
  expect(module.studySheet!({ ...attemptSucceeded, action }, { asked: false, onStarted: () => {} })).toBeNull();
});

it.each(["md", "mc", "relax"])("offers a study of a %s run behind a button", async (action) => {
  await renderApp(<>{module.studySheet!({ ...attemptSucceeded, action }, { asked: false, onStarted: () => {} })}</>);
  expect(page.getByRole("dialog").query()).toBeNull();
  await userEvent.click(page.getByRole("button", { name: "Study" }));
  await expect.element(page.getByRole("dialog", { name: "Study" })).toBeVisible();
});

it("opens at once when the address asked for a study", async () => {
  await renderApp(<>{module.studySheet!({ ...attemptSucceeded, action: "md" }, { asked: true, onStarted: () => {} })}</>);
  await expect.element(page.getByRole("dialog", { name: "Study" })).toBeVisible();
});
