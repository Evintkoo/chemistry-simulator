import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { ResourceEstimateCard } from "./ResourceEstimateCard.tsx";

afterEach(cleanup);

const card = (loading: boolean, value: number | null, warnings: string[] = []) =>
  renderThemed(
    <ResourceEstimateCard loading={loading} estimate={value === null ? null : [{ label: "Memory", value, unit: "MiB", limit: 8 }]} warnings={warnings} />,
  ).container.textContent!;

test("loading, none, over and at the limit, warnings", () => {
  expect(card(true, null)).toContain("Estimating");
  expect(card(false, null)).toContain("No estimate");
  expect(card(false, 9)).toContain("Over limit");
  expect(card(false, 8)).not.toContain("Over limit");
  expect(card(false, 8, ["Large neighbour list"])).toContain("Large neighbour list");
});
