import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { StudyButton } from "./StudyButton.tsx";

afterEach(cleanup);

it("opens the sheet with its content and closes it again", async () => {
  render(<StudyButton asked={false}><p>Study form</p></StudyButton>);
  expect(page.getByText("Study form").query()).toBeNull();
  await userEvent.click(page.getByRole("button", { name: "Study" }));
  await expect.element(page.getByText("Study form")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Close" }));
  await expect.poll(() => page.getByText("Study form").query()).toBeNull();
});

it("starts open when asked to", async () => {
  render(<StudyButton asked><p>Study form</p></StudyButton>);
  await expect.element(page.getByText("Study form")).toBeVisible();
});
