import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { createApi, createClientLog } from "@bstudio/web-client";
import { artifactListRelax, attemptNonconverged, study } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { formationOf, VacancyStudy, vacancyStudyActions } from "./VacancyStudy.tsx";

afterEach(cleanupApp);

const template = study.points[0]!;
const vacancy = {
  ...study, kind: "vacancy" as const,
  points: [0, 1].map((flag) => ({
    ...template, index: flag, label: { vacancy: flag },
    attempt: { ...template.attempt, id: `a${flag}`, state: "nonconverged" as const, validity: "partial" as const },
  })),
};

it("shows a number only from a succeeded and accepted analysis", () => {
  const list = { ...artifactListRelax, manifest: { ...artifactListRelax.manifest!, summary: {
    vacancy_formation_energy: { value: 6, units: "epsilon" }, max_displacement: { value: 0.1, units: "sigma" },
  } } };
  const found = (state: "succeeded" | "running" | "failed", validity: "accepted" | "partial" | null) =>
    formationOf({ attempt: { ...attemptNonconverged, state, validity }, list: list as never });
  expect(found("succeeded", "accepted")).toEqual({ kind: "ready", energy: 6, maxDisplacement: 0.1 });
  expect(found("succeeded", "partial")).toEqual({ kind: "failed", state: "succeeded" });
  expect(found("running", null)).toEqual({ kind: "pending", state: "running" });
  expect(found("failed", null)).toEqual({ kind: "failed", state: "failed" });
  expect(formationOf(null)).toEqual({ kind: "none" });
});

it("disables the computation with the reason and shows no energy for a nonconverged pair", async () => {
  const view = await renderApp(<VacancyStudy study={vacancy} />, {
    "GET /api/v1/attempts/a0/artifacts": [{ status: 200, json: { ...artifactListRelax, artifacts: [] } }],
    "GET /api/v1/attempts/a1/artifacts": [{ status: 200, json: { ...artifactListRelax, artifacts: [] } }],
  });
  await expect.element(page.getByText("Relaxation did not converge (pristine)")).toBeVisible();
  expect(view.container.querySelector("[data-testid=vacancy_formation_energy]")).toBeNull();
});

it("reports a dead server", async () => {
  const api = createApi({
    baseUrl: "http://127.0.0.1:1", fetchImpl: (i, o) => fetch(i, o), log: createClientLog({ level: "info", now: () => 0 }),
    onServerVersion: () => {}, sleep: async () => {},
  });
  const got = await vacancyStudyActions(api).compute("p", artifactListRelax.config as never, "r", { pristine: "a", vacancy: "b" }, "k");
  expect(got.ok ? "ok" : got.error.code).toBe("network");
});
