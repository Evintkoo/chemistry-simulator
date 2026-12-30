import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { QuantityField } from "./QuantityField.tsx";

afterEach(cleanup);

test("errors are linked alerts and the unit can change", async () => {
  const units: string[] = [];
  const { container } = renderThemed(
    <QuantityField id="r" label="Distance" raw="1.4" unit="angstrom" allowedUnits={["angstrom", "bohr"]} errors={["too short"]} onChange={() => {}} onUnitChange={(u) => units.push(u)} />,
  );
  const alert = container.querySelector('[role="alert"]')!;
  expect(alert.textContent).toBe("too short");
  expect(container.querySelector("input")!.getAttribute("aria-describedby")).toContain(alert.id);
  await userEvent.selectOptions(container.querySelector("select")!, "bohr");
  expect(units).toEqual(["bohr"]);
});
