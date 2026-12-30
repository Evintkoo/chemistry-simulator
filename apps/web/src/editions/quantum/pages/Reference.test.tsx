import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import Reference from "./Reference.tsx";

afterEach(cleanup);

it("has its heading", async () => {
  render(<Reference />);
  await expect.element(page.getByRole("heading", { level: 1, name: "Reference results" })).toBeVisible();
});
