import type { QuantumStructure } from "@bstudio/contracts";

/** H2 molecules on a grid: `count` hydrogen atoms, one AO each in sto-3g and two in 6-31g. */
export function hydrogens(count = 64): QuantumStructure {
  const atoms = Array.from({ length: count }, (_, i) => {
    const m = Math.floor(i / 2);
    return { id: i + 1, z: 1, xyz_bohr: [(m % 4) * 4, (Math.floor(m / 4) % 4) * 4, Math.floor(m / 16) * 4 + (i % 2) * 1.4] };
  });
  return { schema: "structure.quantum/1", atoms, charge: 0, multiplicity: 1 } as QuantumStructure;
}
