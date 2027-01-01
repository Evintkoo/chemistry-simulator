import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { createMeshClient, spawnMeshWorker } from "@bstudio/ui-science";
import { createClientLog } from "@bstudio/web-client";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { attemptSucceeded } from "../../../../../../tests/web/fixtures.ts";
import { computeMeshes, surfaceState } from "../model/meshes.ts";
import { viewOf } from "../model/fieldPage.ts";
import { density, orbital } from "../testdata/field.ts";
import { paintSlice } from "./ElectronicFieldViewport.tsx";
import { FieldRunView, type FieldRunViewProps } from "./FieldRunView.tsx";

afterEach(cleanup);

const props: FieldRunViewProps = {
  error: null, form: null, blocked: null, field: null, view: null, surfaces: { kind: "loading" }, theme: "light",
  onIso: () => {}, onAxis: () => {}, onSlice: () => {}, onFigure: () => {}, onReload: () => {},
};
const loaded = (data: typeof density): FieldRunViewProps => ({
  ...props,
  field: { state: "ready", value: { attempt: { ...attemptSucceeded, validity: "accepted" }, data } },
  view: viewOf({}, data),
});

it("has its heading", async () => {
  render(<FieldRunView {...props} />);
  await expect.element(page.getByRole("heading", { level: 2, name: "Fields" })).toBeVisible();
});

it("disables the field action with its reason", async () => {
  render(<FieldRunView {...props} blocked="Fields need a converged, accepted SCF run" />);
  await expect.element(page.getByRole("button", { name: "Compute field" })).toHaveAttribute("aria-disabled", "true");
  await expect.element(page.getByText("Fields need a converged, accepted SCF run")).toBeVisible();
});

it("shows the grid, the units and the arbitrary sign of an orbital", async () => {
  const view = render(<FieldRunView {...loaded(orbital)} />);
  await expect.element(page.getByText("9 x 9 x 9")).toBeVisible();
  expect(view.container.querySelector("tr[data-row=max] [data-value]")!.getAttribute("data-unit")).toBe("bohr^-3/2");
  expect(view.container.querySelector("tr[data-row=integral] [data-value]")!.getAttribute("data-unit")).toBe("bohr^3/2");
  await expect.element(page.getByText(/overall sign is arbitrary\./).first()).toBeVisible();
  await expect.element(page.getByRole("img", { name: "Field slice" })).toBeVisible();
});

const bad = [
  ["shape", new Float64Array(3), density.grid, 0.02],
  ["non_finite", Float64Array.from(density.values, (v, i) => (i === 7 ? NaN : v)), density.grid, 0.02],
  ["too_large", Float64Array.from({ length: 128 ** 3 }, (_, n) => ((n + (n >> 7) + (n >> 14)) & 1)),
    { ...density.grid, shape: [128, 128, 128] as [number, number, number] }, 0.5],
] as const;

it.each(bad)("shows a %s refusal without a surface and logs it", async (code, field, grid, iso) => {
  const client = createMeshClient(spawnMeshWorker());
  const log = createClientLog({ level: "info", now: () => 0 });
  const meshes = await computeMeshes(client, log, "attempt", { kind: "isosurface", field, grid, iso }, new AbortController().signal);
  client.dispose();
  const view = render(<FieldRunView {...loaded(density)} surfaces={surfaceState(meshes, false, "light")} />);
  await expect.element(page.getByText(code, { exact: true })).toBeVisible();
  expect(view.container.querySelector("[data-mesh]")).toBeNull();
  expect(log.entries()).toEqual([{ ts: 0, level: "info", event: "client_mesh_failed", code, attemptId: "attempt" }]);
}, 60_000);

it("says the slice picture is not available without a 2D context", async () => {
  const webgl = document.createElement("canvas");
  expect(webgl.getContext("webgl2")).not.toBeNull();
  expect(paintSlice(webgl, 1, 1, new Uint8ClampedArray(4))).toBe(false);
  render(<FieldRunView {...loaded(density)} paint={(_canvas, width, height, rgba) => paintSlice(webgl, width, height, rgba)} />);
  await expect.element(page.getByText(/^Not available: this browser gives no 2D canvas/)).toBeVisible();
});

it("lists a limit once: the sentence, and an engine limitation only when no sentence says it", async () => {
  render(<FieldRunView {...loaded({ ...density, limitations: ["gas phase", "finite basis", "no d shells"] })} />);
  await expect.element(page.getByText("no d shells", { exact: true })).toBeVisible();
  expect(page.getByText("gas phase", { exact: true }).query()).toBeNull();
  expect(page.getByText("finite basis", { exact: true }).query()).toBeNull();
});

it("shows the picture before the numbers of the grid, the validity once, and names each note", async () => {
  const { container } = render(<FieldRunView {...loaded(density)} />);
  const before = container.querySelector('[aria-label="Surfaces"]')!.compareDocumentPosition(container.querySelector('[aria-label="Field data"]')!);
  expect(before & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(container.textContent!.match(/Accepted/g)).toHaveLength(1);
  expect(container.textContent).not.toContain("Note 1");
  expect(container.textContent).toContain("Orbital sign");
  expect(container.textContent).toContain("Step between points");
});

it("gets the two lobes of an orbital and the one mesh of a density from the worker", async () => {
  const client = createMeshClient(spawnMeshWorker());
  const log = createClientLog({ level: "info", now: () => 0 });
  const ask = (kind: "signed" | "isosurface", data: typeof density) =>
    computeMeshes(client, log, "a", { kind, field: data.values, grid: data.grid, iso: 0.02 }, new AbortController().signal);
  expect((await ask("signed", orbital)).kind).toBe("lobes");
  expect((await ask("isosurface", density)).kind).toBe("density");
  client.dispose();
}, 60_000);

const form: Omit<NonNullable<FieldRunViewProps["form"]>, "onSubmit"> = {
  nuclei: [[0, 0, -0.7], [0, 0, 0.7]], orbitals: [{ index: 1, energy: -0.5, occupancy: 2 }, { index: 2, energy: 0.6, occupancy: 0 }],
  orbital: 7, gate: { enabled: true as const }, busy: false, error: null, onReload: () => {},
};

it("asks for the field that was chosen on the grid that was typed, and says what is wrong with a grid", async () => {
  const asked: unknown[] = [];
  render(<FieldRunView {...props} form={{ ...form, onSubmit: (o) => asked.push(o) }} />);
  await page.getByText("Advanced: choose the field and its grid").click();
  await page.getByRole("textbox", { name: "Points x" }).fill("x");
  await page.getByRole("button", { name: "Compute field" }).click();
  await expect.element(page.getByRole("alert").first()).toBeVisible();
  expect(asked).toEqual([]);
  await page.getByRole("textbox", { name: "Points x" }).fill("9");
  await page.getByRole("textbox", { name: "Origin y" }).fill("-2");
  await page.getByRole("textbox", { name: "Spacing" }).fill("0.5");
  await page.getByRole("radio", { name: "Orbital" }).click();
  await page.getByRole("button", { name: "Compute field" }).click();
  expect(asked).toMatchObject([{ quantity: "orbital", orbital: 2, grid: { shape: [9, 31, 35] } }]);
});

it("starts on the first orbital when none is marked and says why no field can be asked", async () => {
  render(<FieldRunView {...props} form={{ ...form, orbital: undefined, gate: { enabled: false, reason: "Server not reachable" }, onSubmit: () => {} }} />);
  await page.getByText("Advanced: choose the field and its grid").click();
  await expect.element(page.getByRole("button", { name: "Compute field" })).toHaveAttribute("aria-disabled", "true");
  await expect.element(page.getByText("Server not reachable")).toBeVisible();
});

it("reads again after a failure, shows a field that is being read and a field job that is not done", async () => {
  let reloads = 0;
  const error = { code: "unavailable" as const, status: 503, traceId: "tr", message: "m", recoverable: true, issues: [] };
  const view = render(<FieldRunView {...props} error={error} field={{ state: "loading" }} onReload={() => (reloads += 1)} />);
  await expect.element(page.getByText("Loading")).toBeInTheDocument();
  await page.getByRole("button", { name: /again|retry/i }).click();
  view.rerender(<FieldRunView {...props} field={{ state: "error", error }} onReload={() => (reloads += 1)} />);
  await page.getByRole("button", { name: /again|retry/i }).click();
  expect(reloads).toBe(2);
  const job = (errorCode: string | null) => <FieldRunView {...props} view={null}
    field={{ state: "ready", value: { attempt: { ...attemptSucceeded, state: "failed", errorCode }, data: null } }} />;
  view.rerender(job("resource_limit"));
  await expect.element(page.getByText("Field job: Failed (resource_limit)")).toBeVisible();
  view.rerender(job(null));
  await expect.element(page.getByRole("link", { name: "Open the field run" })).toBeVisible();
});

it("calls a field without a verdict unavailable", async () => {
  const value = loaded(density);
  render(<FieldRunView {...value} field={{ state: "ready", value: { attempt: { ...attemptSucceeded, validity: null }, data: density } }} />);
  await expect.poll(() => document.body.textContent).toContain("Not available");
});
