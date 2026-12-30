import { lazy } from "react";
import type { Feature } from "../feature.ts";

const Reference = lazy(() => import("../pages/Reference.tsx").then((m) => ({ default: m.Reference })));

export default { referencePage: Reference } satisfies Feature;
