import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { orbitals } from "../testdata/field.ts";
import { OrbitalSelector } from "./OrbitalSelector.tsx";

afterEach(cleanup);

it("lists each orbital with energy, unit and occupancy and reports the 1-based choice", async () => {
  const onChange = vi.fn();
  render(<OrbitalSelector orbitals={orbitals} value={1} onChange={onChange} />);
  await userEvent.selectOptions(page.getByLabelText("Orbital"), "2: 0.67 hartree, occupancy 0");
  expect(onChange).toHaveBeenCalledWith(2);
});
