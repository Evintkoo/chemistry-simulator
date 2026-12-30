import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { MoleculeView } from "./MoleculeView.tsx";

afterEach(cleanup);

it("has its heading", async () => {
  render(<MoleculeView />);
  await expect.element(page.getByRole("heading", { level: 1, name: "Molecule" })).toBeVisible();
});
