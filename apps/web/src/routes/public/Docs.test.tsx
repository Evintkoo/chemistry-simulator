import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../packages/ui/src/testdata/render.tsx";
import { Docs } from "./Docs.tsx";

afterEach(cleanup);

it("states the methods, limits and privacy", async () => {
  const view = render(<Docs />);
  for (const text of ["Lennard-Jones", "restricted Hartree-Fock", "32,768", "64 atomic basis functions", "calls no other host"]) {
    expect(view.container.textContent).toContain(text);
  }
  await expect.element(page.getByRole("heading", { name: "Keyboard shortcuts" })).toBeVisible();
});
