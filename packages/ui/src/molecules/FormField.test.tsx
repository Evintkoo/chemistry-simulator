import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { FormField } from "./FormField.tsx";

afterEach(cleanup);

test("label, help and error are linked to the control", () => {
  const { container } = renderThemed(
    <FormField id="s" label="Seed" help="Any integer" error="Required">
      {(a) => <input id={a.id} aria-describedby={a.describedBy} aria-invalid={a.invalid} />}
    </FormField>,
  );
  const input = container.querySelector("input")!;
  expect(input.labels![0]!.textContent).toBe("Seed");
  expect(input.getAttribute("aria-describedby")!.split(" ").map((id) => document.getElementById(id)!.textContent)).toEqual(["Any integer", "Required"]);
  expect(input.getAttribute("aria-invalid")).toBe("true");
});
