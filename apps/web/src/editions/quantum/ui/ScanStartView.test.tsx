import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { ScanStartView } from "./ScanStartView.tsx";

afterEach(cleanup);

const props = { error: null, actionError: null, busy: false, gate: { enabled: true as const }, onSubmit: () => {}, onReload: () => {} };

it("has its heading and gives the reason it is disabled", async () => {
  render(<ScanStartView {...props} gate={{ enabled: false, reason: "Bond scan supports H2 only" }} />);
  await expect.element(page.getByRole("heading", { level: 2, name: "Bond scan" })).toBeVisible();
  await expect.element(page.getByText("Bond scan supports H2 only")).toBeVisible();
});

it("submits bohr distances and refuses bad ones", async () => {
  const submitted: (readonly number[])[] = [];
  render(<ScanStartView {...props} onSubmit={(d) => { submitted.push(d); }} />);
  await userEvent.selectOptions(page.getByLabelText("Distance unit"), "bohr");
  await userEvent.fill(page.getByLabelText("Distances", { exact: true }), "1.4 1.4");
  await userEvent.click(page.getByRole("button", { name: "Start bond scan" }));
  await expect.element(page.getByText("Each distance may be given once")).toBeVisible();
  expect(submitted).toEqual([]);
  await userEvent.fill(page.getByLabelText("Distances", { exact: true }), "0.5, 1.4");
  await userEvent.click(page.getByRole("button", { name: "Start bond scan" }));
  expect(submitted).toContainEqual([0.5, 1.4]);
});
