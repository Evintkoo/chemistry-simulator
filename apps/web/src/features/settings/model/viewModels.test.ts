import { expect, it } from "vitest";
import { formatBytes, retentionText } from "./viewModels.ts";

it("states the retention days", () => {
  expect(retentionText(30)).toBe("Deleted simulations are removed after 30 days, with exports and comparisons that use them.");
});

it("formats bytes in binary units", () => {
  expect([0, 1023, 1024, 1610612736].map(formatBytes)).toEqual(["0 B", "1023 B", "1.0 KiB", "1.5 GiB"]);
});
