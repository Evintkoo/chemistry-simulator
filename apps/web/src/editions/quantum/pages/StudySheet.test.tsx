import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { artifactListMd, attemptSucceeded, study } from "../../../../../../tests/web/fixtures.ts";
import type { Routes } from "../../../../../../tests/web/testServer.ts";
import { cleanupApp, renderApp, sent } from "../../../app/testdata/app.tsx";
import { StudySheet } from "./StudySheet.tsx";

afterEach(cleanupApp);

const run = { ...attemptSucceeded, edition: "quantum" as const, action: "scf" };
const artifacts = `GET /api/v1/attempts/${run.id}/artifacts`;
const of = (...zs: number[]) => ({ status: 200, json: { ...artifactListMd, config: { structure: { atoms: zs.map((z) => ({ z })) } } } });
const problem = { type: "about:blank", title: "t", status: 422, code: "unsupported", detail: "d", traceId: "tr", recoverable: false, issues: [] };
const sheet = (routes: Routes, went: string[] = []) => renderApp(<StudySheet run={run} asked={false} onStarted={(to) => went.push(to)} />, routes);

it("says while the setup is read and when it cannot be", async () => {
  const slow = await sheet({ [artifacts]: [{ status: 200, hang: true }] });
  await expect.element(page.getByText("Reading the setup…")).toBeVisible();
  slow.unmount();
  await cleanupApp();
  await sheet({ [artifacts]: [{ status: 422, json: problem }] });
  await expect.element(page.getByText("The setup of this run could not be read.")).toBeVisible();
});

it("offers a bond scan for the hydrogen molecule only", async () => {
  await sheet({ [artifacts]: [of(8, 1, 1)] });
  await expect.element(page.getByText("A bond length scan is offered for the hydrogen molecule (H₂) only.")).toBeVisible();
});

it("starts one run per bond length, in bohr, and opens the study", async () => {
  const went: string[] = [];
  const app = await sheet({ [artifacts]: [of(1, 1)], "POST /api/v1/studies": [{ status: 201, json: study }] }, went);
  const field = page.getByRole("textbox", { name: "Bond lengths (Å), separated by commas" });
  await userEvent.fill(field, "x");
  await expect.element(page.getByRole("alert")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Start 0 runs" })).toBeDisabled();
  await userEvent.fill(field, "0.74, 0.9");
  await userEvent.click(page.getByRole("button", { name: "Start 2 runs" }));
  await expect.poll(() => went).toEqual([`/quantum/studies/${study.id}`]);
  const [post] = (await sent(app, "POST", "/api/v1/studies")) as unknown as { body: { kind: string; distancesBohr: number[] } }[];
  expect(post!.body.kind).toBe("bond_scan");
  expect(post!.body.distancesBohr.map((d) => d.toFixed(3))).toEqual(["1.398", "1.701"]);
});

it("shows a refusal", async () => {
  await sheet({ [artifacts]: [of(1, 1)], "POST /api/v1/studies": [{ status: 422, json: problem }] });
  await userEvent.click(page.getByRole("button", { name: /^Start \d+ runs$/ }));
  await expect.element(page.getByText("unsupported")).toBeVisible();
});

it("offers no scan for a run whose setup names no molecule", async () => {
  await sheet({ [artifacts]: [{ status: 200, json: { ...artifactListMd, config: {} } }] });
  await expect.element(page.getByText("A bond length scan is offered for the hydrogen molecule (H₂) only.")).toBeVisible();
});
