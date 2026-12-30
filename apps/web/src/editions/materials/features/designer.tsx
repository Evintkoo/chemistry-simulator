import { lazy } from "react";
import type { Feature } from "../feature.ts";

const Designer = lazy(() => import("../pages/Designer.tsx").then((m) => ({ default: m.Designer })));

export default {
  experimentPage: Designer,
  starters: [{
    id: "lj-256",
    title: "256-atom Lennard-Jones",
    summary: "An FCC lattice of 256 atoms with constant-energy molecular dynamics settings.",
    start: (api) => import("../starter.ts").then((m) => m.startTutorial(api)),
  }],
} satisfies Feature;
