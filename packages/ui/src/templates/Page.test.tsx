import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { Page } from "./Page.tsx";

afterEach(cleanup);

test.each([360, 768, 1024, 1440])("at %s px: one h1, actions, content and no sideways scroll", async (width) => {
  await page.viewport(width, 800);
  const { container } = renderThemed(
    <Page heading="Title" actions={<button type="button">Act</button>}>
      <p>Body</p>
    </Page>,
  );
  expect([...container.querySelectorAll("h1")].map((h) => h.textContent)).toEqual(["Title"]);
  expect(container.textContent).toBe("TitleActBody");
  expect(container.querySelector("main")).toBeNull();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
});

test("a page uses the whole width of a wide screen", async () => {
  await page.viewport(1920, 900);
  const { container } = renderThemed(<Page heading="Title">Body</Page>);
  const box = container.querySelector(".ui-page")!.getBoundingClientRect();
  expect(box.width).toBeGreaterThan(window.innerWidth - 32);
});
