// A five-point study built on the shared attempt fixture: one failed point, four with literal energies.
import type { ResultManifest } from "@bstudio/contracts";
import { attemptSucceeded } from "../../../../../../tests/web/fixtures.ts";
import type { StudyData } from "../model/scanPage.ts";

const distances = [0.94, 1.13, 1.4, 1.7, 2.83];
const energies = [-1.06, -1.1, -1.11, -1.08, null];

const attempt = (i: number) => ({
  ...attemptSucceeded, id: `a${i}`, state: energies[i] === null ? ("nonconverged" as const) : ("succeeded" as const),
  validity: energies[i] === null ? ("partial" as const) : ("accepted" as const),
});

export const scan: StudyData = {
  study: {
    id: "s", projectId: "p", kind: "bond_scan", createdAt: "",
    points: distances.map((distanceBohr, i) => ({ index: i, label: { distanceBohr }, jobId: `j${i}`, attempt: attempt(i) })),
  },
  summaries: new Map(energies.map((value, i) => [
    `a${i}`,
    { iterations: { value: 4, units: "1" }, ...(value === null ? {} : { e_total: { value, units: "hartree" } }) } as ResultManifest["summary"],
  ])),
};
