import { createElement, lazy } from "react";
import type { Feature } from "../feature.ts";

const CompareContent = lazy(() => import("../pages/CompareContent.tsx").then((m) => ({ default: m.CompareContent })));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default {
  compareContent: (comparison) => createElement(CompareContent, { key: comparison.id, comparison }),
  // `rdf`: one analysis attempt per compared run, comma separated, in run order.
  parseCompareExtras(q) {
    const ids = typeof q.rdf === "string" ? q.rdf.split(",").filter((id) => UUID.test(id)) : [];
    const extras: Record<string, string> = {};
    if (ids.length > 0) extras.rdf = ids.join(",");
    return extras;
  },
} satisfies Feature;
