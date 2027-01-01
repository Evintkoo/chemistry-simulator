import { expect, test } from "vitest";
import preview from "./preview.tsx";

test("starts light where no theme is asked for, and puts theme and edition on the page", () => {
  expect(preview.initialGlobals).toEqual({ theme: "light", edition: "materials" });
  const decorate = (preview.decorators as ((story: () => null, context: object) => unknown)[])[0]!;
  decorate(() => null, { globals: { theme: "dark", edition: "quantum" } });
  expect([document.documentElement.dataset.theme, document.documentElement.dataset.edition]).toEqual(["dark", "quantum"]);
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.edition;
});
