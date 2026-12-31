import { expect, it } from "vitest";
import { comparison } from "../../../../../../tests/web/fixtures.ts";
import { keyRows, runNames, settingWords, shownValue } from "./names.ts";

it("labels runs by letter and what differs, never by id", () => {
  expect(runNames(2, comparison.differences)).toEqual(["A · time step 0.002", "B · time step 0.004"]);
  expect(runNames(3, [])).toEqual(["A", "B", "C"]);
  expect(runNames(2, [{ path: "/structure", values: [{ atoms: 1 }, { atoms: 2 }] }])).toEqual(["A", "B"]);
});

it("says settings and their values in words", () => {
  expect(settingWords("/initial_temperature")).toBe("Temperature");
  expect(settingWords("/basis/name")).toBe("Detail");
  expect(settingWords("/scf/energy_tol_hartree")).toBe("Energy tol hartree");
  expect([shownValue(1.4), shownValue("sto-3g"), shownValue({ a: 1 }), shownValue(undefined)]).toEqual(["1.4", "sto-3g", "differs", "not set"]);
});

it("puts one quantity on a row with the difference of two runs", () => {
  const [row] = keyRows(comparison);
  expect(row).toMatchObject({ name: "temperature_mean", values: [1.19, 1.21] });
  expect(row!.difference).toBeCloseTo(0.02, 9);
});
