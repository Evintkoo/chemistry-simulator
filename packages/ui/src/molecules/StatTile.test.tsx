import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { StatTile } from "./StatTile.tsx";

afterEach(cleanup);

test("shows label, number and unit", () => {
  const { container } = renderThemed(<StatTile label="Temperature" value={0.7183654} unit="ε/kB" />);
  expect(container.textContent).toBe("Temperature0.7184ε/kB");
});

test("a missing value is a dash read as not available, without a unit", () => {
  const { container } = renderThemed(<StatTile label="Energy" value={null} unit="hartree" />);
  expect(container.textContent).toBe("Energy—");
  expect(container.querySelector('[aria-label="not available"]')).not.toBeNull();
});
