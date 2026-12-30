import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../packages/ui/src/testdata/render.tsx";
import { NotFound } from "./NotFound.tsx";

afterEach(cleanup);

it("links to the start page", async () => {
  render(<NotFound />);
  await expect.element(page.getByRole("link", { name: "Go to the start page" })).toHaveAttribute("href", "/");
});
