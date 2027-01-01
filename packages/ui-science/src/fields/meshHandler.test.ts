import { describe, expect, it } from "vitest";
import { isosurface, signedLobes } from "./marchingTetrahedra.ts";
import { createMeshHandler } from "./meshHandler.ts";
import { cube } from "./testdata/grid.ts";

// One inside corner at grid point (1,1,1), shared by 8 cells and 24 tetrahedra.
const field = new Float64Array(64);
field[(1 * 4 + 1) * 4 + 1] = 1;
const grid = cube(4);

function run(kind: "isosurface" | "signed") {
  const posted: { message: unknown; transfer: unknown[] }[] = [];
  const handle = createMeshHandler((message, transfer = []) => posted.push({ message, transfer }));
  handle({ data: { id: 7, req: { kind, field, grid, iso: 0.5 } } } as MessageEvent);
  return posted[0]!;
}

describe("meshHandler", () => {
  it("posts one surface with its three arrays transferred", () => {
    const direct = isosurface(field, grid, 0.5);
    expect(direct.ok && direct.value.indices.length / 3).toBe(24);
    const { message, transfer } = run("isosurface");
    expect(message).toEqual({ id: 7, result: direct });
    expect(transfer).toHaveLength(3);
  });

  it("posts both lobes", () => {
    const { message, transfer } = run("signed");
    expect(message).toEqual({ id: 7, result: signedLobes(field, grid, 0.5) });
    expect(transfer).toHaveLength(6);
  });
});

it("posts the refusal of a field with no number, with nothing to transfer", () => {
  const bad = field.slice();
  bad[0] = Number.NaN;
  for (const kind of ["isosurface", "signed"] as const) {
    const posted: { message: unknown; transfer: unknown[] }[] = [];
    createMeshHandler((message, transfer = []) => posted.push({ message, transfer }))(
      { data: { id: 1, req: { kind, field: bad, grid, iso: 0.5 } } } as MessageEvent);
    expect(posted).toEqual([{ message: { id: 1, result: { ok: false, error: "non_finite" } }, transfer: [] }]);
  }
});
