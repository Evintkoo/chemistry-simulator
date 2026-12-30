import { expect, it } from "vitest";
import { capabilities } from "../../../../../../tests/web/fixtures.ts";
import { referenceList } from "./referencePage.ts";

it("compares each row with the running quantum worker", () => {
  const row = {
    gate: "Q-G07", datasetVersion: "d", measured: 0, tolerance: 1, status: "pass" as const, inputSha256: "i", engineDigest: "sha256:q", citation: "c",
  };
  const worker = { ...capabilities.editions[0]!, edition: "quantum" as const, workerDigest: "sha256:q" };
  expect(referenceList({ ...capabilities, editions: [worker], references: [row] })).toEqual([{ ...row, current: true }]);
  expect(referenceList({ ...capabilities, editions: [], references: [row] })).toEqual([{ ...row, current: false }]);
});
