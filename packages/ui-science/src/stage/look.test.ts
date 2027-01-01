import { describe, expect, it } from "vitest";
import { hexRgb, STOPS } from "./colormap.ts";
import { element } from "./elements.ts";
import { albedoFor, material, onScreen, tonemap, toLinear, toSrgb } from "./look.ts";

const off = (a: readonly number[], b: readonly number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!))) * 255;

describe("look", () => {
  it("converts between sRGB and linear light", () => {
    expect(toSrgb(toLinear(0.5))).toBeCloseTo(0.5, 6);
    expect(toLinear(0.5)).toBeCloseTo(0.214, 3);
  });

  it("leaves midtones alone and rolls highlights off", () => {
    tonemap([0.5, 0.3, 0.2]).forEach((v, i) => expect(v).toBeCloseTo([0.46, 0.26, 0.16][i]!, 6));
    expect(Math.max(...tonemap([8, 8, 8]))).toBeLessThanOrEqual(1);
  });

  // A speed color must be readable against the legend: within 16 of 255 per channel.
  it.each([...STOPS])("shows the colormap color %s on a particle", (stop) => {
    const m = material(0);
    expect(off(onScreen(albedoFor(hexRgb(stop), m), m), hexRgb(stop))).toBeLessThanOrEqual(16);
  });

  it.each([1, 6, 7, 8, 16, 18])("keeps the element color of Z=%i", (z) => {
    const m = material(z);
    const color = hexRgb(element(z).color);
    expect(off(onScreen(albedoFor(color, m), m), color)).toBeLessThanOrEqual(16);
  });
});

it("makes metals look like metal", () => {
  expect(material(13)).toEqual({ roughness: 0.4, metalness: 0.45 });
});
