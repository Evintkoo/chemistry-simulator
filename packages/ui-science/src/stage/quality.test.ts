import { describe, expect, it } from "vitest";
import { createGovernor, QUALITY, startLevel } from "./quality.ts";

const feed = (g: ReturnType<typeof createGovernor>, ms: number, n = 40) => {
  for (let i = 0; i < n; i += 1) g.frame(ms);
  return g.level;
};

describe("quality", () => {
  it("starts high for small systems and balanced for large ones", () => {
    expect(startLevel(256, 1440 * 900)).toBe("high");
    expect(startLevel(10_000, 1440 * 900)).toBe("balanced");
    expect(startLevel(256, 2560 * 1440)).toBe("balanced");
  });

  it("steps down only when frames stay slow", () => {
    const g = createGovernor("high");
    expect(feed(g, 16.7, 200)).toBe("high");
    expect(feed(g, 25, 39)).toBe("high");
    expect(feed(g, 25, 1)).toBe("balanced");
    expect(feed(g, 25)).toBe("fast");
    expect(feed(g, 25)).toBe("fast");
    g.reset("high");
    expect(feed(g, 1000, 100)).toBe("high");
  });

  it("supersamples a plain screen in high quality", () => {
    expect(QUALITY.high.scale(1)).toBe(1.5);
    expect(QUALITY.high.scale(3)).toBe(2);
    expect(QUALITY.balanced.scale(2)).toBe(1.25);
    expect(QUALITY.fast.scale(2)).toBe(1);
    expect(QUALITY.fast.scale(0.5)).toBe(0.5);
  });
});
