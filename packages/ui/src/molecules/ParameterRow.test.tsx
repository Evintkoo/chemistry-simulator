import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { ParameterRow } from "./ParameterRow.tsx";

afterEach(cleanup);

test("groups a label with its control", () => {
  const group = renderThemed(<ParameterRow label="Seed">42</ParameterRow>).container.querySelector('[role="group"]')!;
  expect([group.getAttribute("aria-label"), group.textContent]).toEqual(["Seed", "Seed42"]);
});
