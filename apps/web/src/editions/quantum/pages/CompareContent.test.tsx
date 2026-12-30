import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { comparison } from "../../../../../../tests/web/fixtures.ts";
import CompareContent from "./CompareContent.tsx";

afterEach(cleanup);

it("has its heading", async () => {
  render(<CompareContent comparison={comparison} />);
  await expect.element(page.getByRole("heading", { level: 1, name: "Comparison" })).toBeVisible();
});
