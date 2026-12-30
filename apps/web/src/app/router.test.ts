import { describe, expect, it } from "vitest";
import { createMemoryHistory } from "@tanstack/react-router";
import type { EditionModule } from "./editionRegistry.ts";
import { createAppRouter } from "./router.tsx";
import { moduleWith } from "./testModules.ts";

async function load(path: string, modules: ReadonlyMap<"materials" | "quantum", EditionModule> = new Map()) {
  const router = createAppRouter(modules, createMemoryHistory({ initialEntries: [path] }));
  await router.load();
  const matches = router.state.matches;
  return { matches, notFound: matches.some((m) => m.status === "notFound" || (m as { globalNotFound?: boolean }).globalNotFound === true) };
}

describe("routes", () => {
  it("resolves an unknown edition and a module page without a module to not found", async () => {
    expect((await load("/physics/runs/y")).notFound).toBe(true);
    expect((await load("/quantum/reference")).notFound).toBe(true);
  });

  it("serves a module page when the module is there", async () => {
    const found = await load("/materials/reference", new Map([["materials", moduleWith()]]));
    expect(found.notFound).toBe(false);
    expect(found.matches.at(-1)?.routeId).toBe("/$edition/reference");
  });

  it("validates the run search with the shared keys and the edition extras", async () => {
    const module = moduleWith({ parseRunExtras: (q): Record<string, number> => (q.iso !== undefined ? { iso: 2 } : {}) });
    const found = await load("/materials/runs/a1?frame=-1&iso=1&junk=1", new Map([["materials", module]]));
    expect(found.matches.at(-1)?.search).toMatchObject({ view: "status", frame: 0, iso: 2 });
  });
});
