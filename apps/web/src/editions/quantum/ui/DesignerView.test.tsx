import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { DesignerView } from "./DesignerView.tsx";

afterEach(cleanup);

it("has its heading", async () => {
  render(<DesignerView />);
  await expect.element(page.getByRole("heading", { level: 1, name: "Method and basis" })).toBeVisible();
});
