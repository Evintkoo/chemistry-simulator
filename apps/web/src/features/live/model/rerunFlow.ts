// The calls that turn a changed setup into a new run.
import type { CanonicalStructure, ProjectDetail, QuantumStructure, RecipeInput } from "@bstudio/contracts";
import type { Flow } from "../../../app/flow.ts";

type Structure = CanonicalStructure | QuantumStructure;

export type Rerun = {
  readonly projectId: string;
  /** The recipe and run on screen. */
  readonly recipeId: string;
  readonly runId: string;
  /** New atoms, or null to keep those of the run. */
  readonly structure: Structure | null;
  readonly oldStructure: Structure;
  /** The new settings, or null to run the same recipe again. */
  readonly input: Omit<RecipeInput, "structureId"> | null;
  /** Stop the run on screen once the server has accepted the new setup. */
  readonly stop: boolean;
  readonly intentKey: string;
};

export function rerunFlow(o: Rerun): Flow<{ id: string }> {
  return (replies) => {
    let at = 0;
    const next = () => replies[at++];
    const store = (structure: Structure) =>
      ({ effect: { call: "createStructure" as const, args: [o.projectId, { source: "inline", structure, parentId: null }] } });
    let recipeId = o.recipeId;
    if (o.input) {
      let structureId: string | undefined;
      if (!o.structure) {
        const project = next();
        if (!project) return { effect: { call: "getProject", args: [o.projectId] } };
        if (!project.ok) return { error: project.error };
        structureId = (project.value as ProjectDetail).recipes.find((r) => r.id === o.recipeId)?.structureId;
      }
      if (structureId === undefined) {
        const stored = next();
        if (!stored) return store(o.structure ?? o.oldStructure);
        if (!stored.ok) return { error: stored.error };
        structureId = (stored.value as { id: string }).id;
      }
      const recipe = next();
      if (!recipe) return { effect: { call: "createRecipe", args: [o.projectId, { ...o.input, structureId }] } };
      if (!recipe.ok) return { error: recipe.error };
      recipeId = (recipe.value as { id: string }).id;
    }
    if (o.stop) {
      const stopped = next();
      if (!stopped) return { effect: { call: "cancelAttempt", args: [o.runId] } };
      // A conflict says the run ended by itself, which is what was wanted.
      if (!stopped.ok && stopped.error.code !== "conflict") return { error: stopped.error };
    }
    const job = next();
    if (!job) return { effect: { call: "submitJob", args: [o.projectId, { recipeId, live: true }, { idempotencyKey: o.intentKey }] } };
    if (!job.ok) return { error: job.error };
    return { done: { id: (job.value as { attempt: { id: string } }).attempt.id } };
  };
}
