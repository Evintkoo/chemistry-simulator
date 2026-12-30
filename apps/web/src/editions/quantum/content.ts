// Fixed text of the quantum edition: model limits, how to read a result, and the H2 tutorial.
export const title = "B-QChem";
export const summary = "Closed-shell Hartree-Fock calculations of small molecules.";
export const starterTitle = "H2 starter";
export const starterSummary = "Hydrogen molecule, STO-3G basis, ready to submit.";

export const limits: readonly string[] = [
  "Gas-phase molecules with fixed nuclei, without relativistic effects.",
  "Closed-shell restricted Hartree-Fock (RHF) only; electron correlation is not included.",
  "Finite STO-3G or 6-31G basis, so energies lie above the complete-basis value.",
  "Elements H to Ne and at most 64 basis functions.",
];

export const interpretation: readonly string[] = [
  "The method is RHF; every value depends on the basis name and version shown with it.",
  "Energies are in hartree, positions and grids in bohr.",
  "The basis is finite and electron correlation is not included.",
  "The overall sign of an orbital is arbitrary; only the sign change between its lobes has a meaning.",
];

export const tutorial: readonly { title: string; body: string }[] = [
  { title: "Start", body: "The H2 starter creates a project with two hydrogen nuclei 0.74 angstrom apart and a filled-in recipe." },
  { title: "Submit", body: "Check the method and basis, then submit the run." },
  { title: "Read the result", body: "Follow the SCF iterations, then read the energies and the orbital table." },
  { title: "Look at the density", body: "Submit a density field from the finished run and view its surface and slices." },
];

/** The engine's short limitation phrases that a sentence of `limits` already says. */
const covered = new Set(["gas phase", "fixed nuclei", "nonrelativistic", "restricted Hartree-Fock without correlation", "finite basis"]);

/** The engine limitations of a run that no sentence covers. */
export const uncovered = (engine: readonly string[]): string[] => [...new Set(engine)].filter((l) => !covered.has(l));
