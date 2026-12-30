import { lazy } from "react";
import type { Feature } from "../feature.ts";

const Structure = lazy(() => import("../pages/Structure.tsx").then((m) => ({ default: m.Structure })));

export default { structurePage: Structure } satisfies Feature;
