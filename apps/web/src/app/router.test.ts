import { expect, it } from "vitest";
import { createMemoryHistory } from "@tanstack/react-router";
import { createAppRouter } from "./router.tsx";
import { moduleWith } from "./testModules.ts";

it("validates the run search with the shared keys and the edition extras", () => {
  const module = moduleWith({ parseRunExtras: (q): Record<string, number> => (q.iso !== undefined ? { iso: 2 } : {}) });
  const router = createAppRouter(new Map([["materials", module]]), createMemoryHistory());
  const validate = router.routesById["/$edition/runs/$aid"].options.validateSearch as (q: Record<string, unknown>) => object;
  expect(validate({ frame: "-1", iso: 1, junk: "1" })).toEqual({ view: "status", frame: 0, iso: 2 });
});
