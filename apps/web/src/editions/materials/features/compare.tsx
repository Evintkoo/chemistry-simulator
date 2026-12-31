import { createElement, lazy } from "react";
import type { Feature } from "../feature.ts";

const CompareContent = lazy(() => import("../pages/CompareContent.tsx").then((m) => ({ default: m.CompareContent })));

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const PAIR = new RegExp(`^${UUID}:${UUID}$`, "i");

export default {
  compareContent: (comparison, names) => createElement(CompareContent, { key: comparison.id, comparison, names }),
  // `rdf`: `run:analysis` attempt id pairs, comma separated: every curve is tied to its run by id.
  parseCompareExtras(q) {
    const ids = typeof q.rdf === "string" ? q.rdf.split(",").filter((pair) => PAIR.test(pair)) : [];
    const extras: Record<string, string> = {};
    if (ids.length > 0) extras.rdf = ids.join(",");
    return extras;
  },
} satisfies Feature;
