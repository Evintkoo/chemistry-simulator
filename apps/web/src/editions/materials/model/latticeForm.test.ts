import { describe, expect, it } from "vitest";
import type { MaterialsStructure } from "@bstudio/contracts";
import { buildLattice } from "@bstudio/domain-core/structure";
import { frozen } from "../../../app/testModules.ts";
import type { Reply } from "../../../app/flow.ts";
import { projectDraft, structureRevision } from "../../../../../../tests/web/fixtures.ts";
import { commitFlow, importFlow, parseLattice, removeAtom, type LatticeRaw } from "./latticeForm.ts";

const raw = (change: Partial<LatticeRaw> = {}): LatticeRaw => frozen({ kind: "fcc", cells: ["2", "3", "4"], density: "0.8", ...change });
const paths = (r: LatticeRaw) => {
  const got = parseLattice(r);
  return got.ok ? [] : got.error.map((i) => i.path);
};

function lattice(): MaterialsStructure {
  const got = buildLattice({ kind: "fcc", cells: [2, 2, 2], density: 0.8 });
  if (!got.ok) throw new Error(got.error.message);
  return frozen(got.value);
}

describe("parseLattice", () => {
  it("reads the replica counts and the density", () => {
    expect(parseLattice(raw())).toEqual({ ok: true, value: { kind: "fcc", cells: [2, 3, 4], density: 0.8 } });
  });

  it.each([
    [{ density: "0" }, "/density"],
    [{ density: "abc" }, "/density"],
    [{ cells: ["0", "3", "4"] as [string, string, string] }, "/cells"],
    [{ cells: ["21", "20", "20"] as [string, string, string] }, "/cells"],
  ])("rejects %j", (change, path) => {
    expect(paths(raw(change))).toEqual([path]);
  });
});

describe("removeAtom", () => {
  it("keeps every other atom and records the parent", () => {
    const s = lattice();
    const out = removeAtom(s, 7, "a".repeat(64));
    const kept = s.atoms.ids.filter((id) => id !== 7);
    expect(out.atoms.ids).toEqual(kept);
    for (const [i, id] of out.atoms.ids.entries()) {
      const before = s.atoms.ids.indexOf(id);
      expect(out.atoms.positions[i]).toEqual(s.atoms.positions[before]);
      expect(out.atoms.images[i]).toEqual(s.atoms.images[before]);
    }
    expect(out.atoms.species_index).toHaveLength(31);
    expect(out.provenance).toEqual({ kind: "vacancy", params: { removed_id: 7 }, parent_sha256: "a".repeat(64) });
    expect(s.atoms.ids).toHaveLength(32);
  });
});

describe("commitFlow", () => {
  const s = lattice();
  const ok = (value: unknown): Reply => ({ ok: true, value });
  const draft = { ...projectDraft, rowVersion: 4 };

  it("stores the revision, clears the draft section and returns the new id", () => {
    const flow = commitFlow("p", s, "parent");
    expect(flow([])).toEqual({ effect: { call: "createStructure", args: ["p", { source: "inline", structure: s, parentId: "parent" }] } });
    expect(flow([ok(structureRevision)])).toEqual({ effect: { call: "getDraft", args: ["p"] } });
    expect(flow([ok(structureRevision), ok(draft)])).toEqual({
      effect: { call: "putDraft", args: ["p", { structure: null, recipe: draft.recipe }, { ifMatch: 4 }] },
    });
    expect(flow([ok(structureRevision), ok(draft), ok(draft)])).toEqual({ done: structureRevision.id });
  });

  it("stops on an error", () => {
    const error = { code: "scientific_validation" as const, status: 422, traceId: "t", message: "m", recoverable: false, issues: [] };
    const flow = commitFlow("p", s, null);
    expect(flow([{ ok: false, error }])).toEqual({ error });
    expect(flow([ok(structureRevision), { ok: false, error }])).toEqual({ error });
    expect(flow([ok(structureRevision), ok(draft), { ok: false, error }])).toEqual({ error });
  });

  it("stores an import the same way", () => {
    const options = { format: "xyz" as const, units: "lj_reduced" as const, cell: [5, 6, 7] as [number, number, number] };
    expect(importFlow("p", "i", options, null)([])).toEqual({
      effect: { call: "createStructure", args: ["p", { source: "import", importId: "i", options, parentId: null }] },
    });
  });
});

it("refuses to remove an atom the structure does not hold", () => {
  expect(() => removeAtom(lattice(), 999, "a".repeat(64))).toThrow("there is no atom 999");
});
