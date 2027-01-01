import { expect, it } from "vitest";
import { createDraft, draftReducer, isDirty, type Draft, type DraftAction } from "./draftReducer.ts";
import { frozen } from "../../../app/testModules.ts";

const run = (s: Draft<number>, a: DraftAction<number>) => draftReducer(frozen(s), a);

it("keeps 50 undo steps and clears redo on edit", () => {
  let s = createDraft(0, null);
  for (let i = 1; i <= 60; i++) s = run(s, { type: "edit", next: i });
  for (let i = 0; i < 50; i++) s = run(s, { type: "undo" });
  expect(s.present).toBe(10);
  expect(run(s, { type: "undo" })).toBe(s);
  expect(run(s, { type: "redo" }).present).toBe(11);
  expect(run(s, { type: "edit", next: 99 }).future).toEqual([]);
  expect(run(s, { type: "edit", next: 10 })).toBe(s);
});

it("tracks dirtiness through save and load", () => {
  const s = createDraft(1, "r1");
  expect(isDirty(s)).toBe(false);
  const edited = run(s, { type: "edit", next: 2 });
  expect(isDirty(edited)).toBe(true);
  expect(isDirty(run(edited, { type: "undo" }))).toBe(false);
  const saved = run(edited, { type: "saved", revision: "r2" });
  expect([saved.base_revision, isDirty(saved)]).toEqual(["r2", false]);
  expect(run(edited, { type: "load", value: 5, revision: "r3" })).toEqual({ present: 5, saved: 5, past: [], future: [], base_revision: "r3" });
});

it("has nothing to redo before anything was undone", () => {
  const start = createDraft("a", null);
  expect(draftReducer(start, { type: "redo" })).toBe(start);
});
