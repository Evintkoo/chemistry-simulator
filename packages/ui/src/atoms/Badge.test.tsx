import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { Badge } from "./Badge.tsx";

afterEach(cleanup);

test("shows the word and its tone", () => {
  const badge = renderThemed(<Badge tone="warning" text="Partial" icon="!" />).container.querySelector(".ui-badge")!;
  expect(badge.getAttribute("data-tone")).toBe("warning");
  expect(badge.querySelector("[aria-hidden]")!.textContent).toBe("!");
  expect(badge.textContent).toContain("Partial");
});
