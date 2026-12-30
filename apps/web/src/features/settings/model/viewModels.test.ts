import { expect, it } from "vitest";
import { formatBytes, retentionText } from "./viewModels.ts";

it("states the retention days", () => {
  expect(retentionText(30)).toBe("A deleted project can be restored for 30 days, then it and the exports and comparisons that include its runs are removed");
});

it("formats bytes in binary units", () => {
  expect([0, 1023, 1024, 1610612736].map(formatBytes)).toEqual(["0 B", "1023 B", "1.0 KiB", "1.5 GiB"]);
});
