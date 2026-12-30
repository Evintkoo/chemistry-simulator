import { expect, it } from "vitest";
import type { ProjectListResponse } from "@bstudio/contracts";
import { ok } from "@bstudio/domain-core";
import { moduleWith } from "../../../app/testModules.ts";
import { starterCards, toProjectRows } from "./viewModels.ts";

it("keeps the server order", () => {
  const items = [{ id: "b" }, { id: "a" }] as ProjectListResponse["items"];
  expect(toProjectRows({ items, nextCursor: null }).map((p) => p.id)).toEqual(["b", "a"]);
});

it("lists the starters of every registered edition", () => {
  const starter = { id: "s", title: "T", summary: "S", start: async () => ok({ to: "/jobs" }) };
  expect(starterCards(new Map([["materials", moduleWith({ starters: [starter] })]]))).toEqual([{ edition: "materials", starter }]);
  expect(starterCards(new Map())).toEqual([]);
});
