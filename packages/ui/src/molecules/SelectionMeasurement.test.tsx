import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { SelectionMeasurement } from "./SelectionMeasurement.tsx";

afterEach(cleanup);

test("no selection and a distance", () => {
  expect(renderThemed(<SelectionMeasurement selectedIds={[]} distance={null} />).container.textContent).toBe("No selection");
  const text = renderThemed(<SelectionMeasurement selectedIds={[0, 1]} distance={{ value: 1.4, unit: "bohr" }} />).container.textContent;
  expect(text).toContain("1.4 bohr");
});
