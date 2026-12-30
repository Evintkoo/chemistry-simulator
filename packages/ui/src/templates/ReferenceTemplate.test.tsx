import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { ReferenceTemplate } from "./ReferenceTemplate.tsx";

afterEach(cleanup);

test.each([360, 768, 1024, 1440])("at %s px: one h1, actions, content and no sideways scroll", async (width) => {
  await page.viewport(width, 800);
  const { container } = renderThemed(
    <ReferenceTemplate heading="Title" actions={<button type="button">Act</button>}>
      <p>Body</p>
    </ReferenceTemplate>,
  );
  expect([...container.querySelectorAll("h1")].map((h) => h.textContent)).toEqual(["Title"]);
  expect(container.textContent).toBe("TitleActBody");
  expect(container.querySelector("main")).toBeNull();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
});
