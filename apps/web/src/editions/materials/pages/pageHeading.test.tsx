// Every page keeps exactly one h1 when its data cannot be read.
import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { ProjectRoute } from "../../../routes/projects/Project.tsx";
import { RunRoute } from "../../../routes/edition/Run.tsx";
import { SettingsRoute } from "../../../routes/settings/Settings.tsx";
import { inRouter } from "./testdata/router.tsx";
import { DesignerPage } from "./Designer.tsx";
import { Reference } from "./Reference.tsx";
import { Structure } from "./Structure.tsx";
import { Study } from "./Study.tsx";

afterEach(cleanupApp);

const none = () => {};

it.each([
  ["Designer", <DesignerPage projectId="p" navigate={none} />],
  ["Structure", <Structure projectId="p" />],
  ["Reference", <Reference />],
  ["Study", <Study studyId="s" kinds={{}} />],
  ["Run", <RunRoute edition="materials" attemptId="a" view="status" module={undefined} onView={none} onNavigate={none} />],
  ["Project", <ProjectRoute projectId="p" hasEditionPages onNavigate={none} />],
  ["Settings", <SettingsRoute />],
])("%s", async (_name, element) => {
  const app = await renderApp(inRouter(element).element, {
    "GET /api/v1/capabilities": [{ status: 404 }], "GET /api/v1/preferences": [{ status: 404 }],
  });
  await expect.element(page.getByRole("alert").first()).toBeVisible();
  expect(app.container.querySelectorAll("h1")).toHaveLength(1);
});
