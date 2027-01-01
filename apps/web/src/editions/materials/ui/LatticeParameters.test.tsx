import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { LatticeParameters } from "./LatticeParameters.tsx";

afterEach(cleanup);

it("shows the problem at its field and reports edits and Generate", async () => {
  const seen: unknown[] = [];
  renderThemed(
    <LatticeParameters value={{ kind: "fcc", cells: ["4", "4", "4"], density: "0" }}
      issues={[{ path: "/density", code: "invalid_density", message: "density must be positive" }]}
      onChange={(v) => seen.push(v)} onGenerate={() => seen.push("generate")} />,
  );
  await expect.element(page.getByText("density must be positive")).toBeVisible();
  await page.getByLabelText("Replicas y").fill("5");
  await page.getByRole("button", { name: "Generate" }).click();
  expect(seen).toEqual([{ kind: "fcc", cells: ["4", "5", "4"], density: "0" }, "generate"]);
});

it("changes the lattice kind and marks the replicas when they are refused", async () => {
  const seen: { kind: string }[] = [];
  renderThemed(<LatticeParameters value={{ kind: "fcc", cells: ["0", "4", "4"], density: "0.8" }}
    issues={[{ path: "/cells", code: "invalid_value", message: "at least one replica" }]} onChange={(v) => seen.push(v)} onGenerate={() => {}} />);
  await expect.element(page.getByText("at least one replica")).toBeVisible();
  await userEvent.selectOptions(page.getByRole("combobox"), "sc");
  expect(seen.map((v) => v.kind)).toEqual(["sc"]);
});
