import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { IsovalueField } from "./IsovalueField.tsx";

afterEach(cleanup);

it("passes on positive numbers only", async () => {
  const onChange = vi.fn();
  render(<IsovalueField value={0.02} unit="bohr^-3" onChange={onChange} />);
  const box = page.getByLabelText("Isovalue (bohr^-3)");
  await userEvent.fill(box, "-1");
  await expect.element(page.getByText("The isovalue must be positive")).toBeVisible();
  expect(onChange).not.toHaveBeenCalled();
  await userEvent.fill(box, "0.05");
  expect(onChange).toHaveBeenLastCalledWith(0.05);
});
