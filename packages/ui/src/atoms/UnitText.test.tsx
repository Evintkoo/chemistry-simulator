import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { NumberFormatProvider } from "./numberFormat.tsx";
import { UnitText } from "./UnitText.tsx";

afterEach(cleanup);

test.each([
  [null, "eV", "—"],
  [Number.NaN, "eV", "NaN eV"],
  [Infinity, "eV", "Infinity eV"],
  [2.5, "1", "2.5"],
])("%s %s", (value, unit, text) => {
  expect(renderThemed(<UnitText value={value} unit={unit} />).container.textContent).toBe(text);
});

test("null is read as not available", () => {
  const { container } = renderThemed(<UnitText value={null} unit="eV" />);
  expect(container.querySelector('[aria-label="not available"]')).not.toBeNull();
});

test("follows the number format preference", () => {
  const { container } = renderThemed(
    <NumberFormatProvider value="scientific">
      <UnitText value={1234567} unit="eV" />
    </NumberFormatProvider>,
  );
  expect(container.textContent).toBe("1.23457e+6 eV");
});
