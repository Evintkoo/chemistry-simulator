import { afterEach, expect, it } from "vitest";
import { attemptSucceeded } from "../../../../../tests/web/fixtures.ts";
import { cleanup, render } from "../../../../../packages/ui/src/testdata/render.tsx";
import { LastRun } from "./LastRun.tsx";

afterEach(cleanup);

const result = { label: "Total energy", value: -1.11676, unit: "hartree" };

it("shows what ran, how it went, its verdict and the key number", () => {
  const text = render(<LastRun attempt={{ ...attemptSucceeded, action: "scf", validity: "partial" }} result={result} />).container.textContent!;
  for (const part of ["Succeeded", "Electronic structure", "Partial", "Total energy", "-1.1168", "hartree"]) expect(text).toContain(part);
});

it("says nothing about a verdict or number that does not exist yet", () => {
  const text = render(<LastRun attempt={{ ...attemptSucceeded, state: "running", validity: null }} result={undefined} />).container.textContent!;
  expect(text).toContain("Running");
  expect(text).not.toContain("Accepted");
  expect(text).not.toContain("Total energy");
});
