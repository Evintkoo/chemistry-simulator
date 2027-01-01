import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../packages/ui/src/testdata/render.tsx";
import { HelpPage, ReferenceChecks } from "./Help.tsx";

afterEach(cleanup);

it("has three tabs and marks the one on screen", async () => {
  const view = render(<HelpPage tab="about"><p>Content</p></HelpPage>);
  await expect.element(page.getByRole("heading", { level: 1, name: "Help" })).toBeVisible();
  expect([...view.container.querySelectorAll("nav a")].map((a) => [a.getAttribute("href"), a.getAttribute("aria-current")])).toEqual([
    ["/docs", null], ["/docs?tab=reference", null], ["/about", "page"],
  ]);
  await expect.element(page.getByText("Content")).toBeVisible();
});

it("links to the reference checks of the kinds that are there", async () => {
  const view = render(<ReferenceChecks editions={new Set(["quantum"])} />);
  await expect.element(page.getByRole("link", { name: "Molecules" })).toHaveAttribute("href", "/quantum/reference");
  expect(view.container.querySelectorAll("li")).toHaveLength(1);
  await expect.element(page.getByRole("link", { name: "Reference checks" })).toHaveAttribute("aria-current", "page");
});
