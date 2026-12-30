import type { QuantumStructure } from "@bstudio/contracts";

/** 32 H2 molecules on a grid: 64 AOs in sto-3g. */
export function hydrogens(): QuantumStructure {
  const atoms = Array.from({ length: 64 }, (_, i) => {
    const m = Math.floor(i / 2);
    return { id: i + 1, z: 1, xyz_bohr: [(m % 4) * 4, (Math.floor(m / 4) % 4) * 4, Math.floor(m / 16) * 4 + (i % 2) * 1.4] };
  });
  return { schema: "structure.quantum/1", atoms, charge: 0, multiplicity: 1 } as QuantumStructure;
}
