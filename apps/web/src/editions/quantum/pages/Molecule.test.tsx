import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import Molecule from "./Molecule.tsx";

afterEach(cleanup);

it("has its heading", async () => {
  render(<Molecule projectId="p" />);
  await expect.element(page.getByRole("heading", { level: 1, name: "Molecule" })).toBeVisible();
});
