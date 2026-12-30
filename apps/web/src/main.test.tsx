import { expect, it } from "vitest";

it("applies the edition from the path and renders into #root", async () => {
  const root = document.body.appendChild(document.createElement("div"));
  root.id = "root";
  history.replaceState(null, "", "/quantum/reference");
  await import("./main.tsx");
  expect(document.documentElement.dataset.edition).toBe("quantum");
  await expect.poll(() => root.textContent?.length ?? 0).toBeGreaterThan(0);
});
