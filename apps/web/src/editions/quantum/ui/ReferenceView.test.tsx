import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { ReferenceView } from "./ReferenceView.tsx";

afterEach(cleanup);

it("has its heading", async () => {
  render(<ReferenceView />);
  await expect.element(page.getByRole("heading", { level: 1, name: "Reference results" })).toBeVisible();
});
