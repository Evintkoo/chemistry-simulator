// Files a `succeeded` run of each action must have produced.
const RUN = ["thermo.bsar", "positions.bsar", "images.bsar", "steps.bsar", "checkpoint.bin", "diagnostics.jsonl"];

export function requiredArtifacts(action: string, definitionKind?: string): readonly string[] {
  switch (action) {
    case "md": return [...RUN, "velocities_final.bsar"];
    case "mc": return RUN;
    case "relax": return ["relax_trace.bsar", "positions.bsar", "ids.bsar", "diagnostics.jsonl"];
    case "analyze": return definitionKind === "rdf" ? ["rdf.bsar"] : definitionKind === "msd" ? ["msd.bsar"] : [];
    case "scf":
      return ["scf_trace.bsar", "coefficients.bsar", "orbital_energies.bsar", "density.bsar", "overlap.bsar", "diagnostics.jsonl"];
    case "field": return ["field.bsar"];
    default: return [];
  }
}
