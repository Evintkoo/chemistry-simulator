import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { IsovalueField } from "./IsovalueField.tsx";

afterEach(cleanup);

it("passes on positive numbers only", async () => {
  const changed: number[] = [];
  render(<IsovalueField value={0.02} unit="bohr^-3" onChange={(v) => { changed.push(v); }} />);
  const box = page.getByLabelText("Isovalue (bohr^-3)");
  await userEvent.fill(box, "-1");
  await expect.element(page.getByText("The isovalue must be positive")).toBeVisible();
  expect(changed).toEqual([]);
  await userEvent.fill(box, "0.05");
  expect(changed.at(-1)).toBe(0.05);
});
