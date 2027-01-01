// What the designer loads and sends.
import type {
  ProjectDetail, ProjectDraft, RecipeInput, RecipeRevision, RecipeValidation, StructureRevision,
} from "@bstudio/contracts";
import type { Result } from "@bstudio/domain-core";
import type { Api, ApiError } from "@bstudio/web-client";
import { keeping, runFlow, perform, type Flow } from "../../../app/flow.ts";
import type { QcDraft } from "./starter.ts";

/** `recipeBase` is the newest committed recipe: what a draft of the form is based on. */
export type DesignerData = {
  structure: StructureRevision | null; draft: QcDraft | null; recipeBase: string | null;
  /** The project's name, for the heading. */
  name: string;
};

export function designerFlow(projectId: string): Flow<DesignerData> {
  return (replies) => {
    const failed = replies.find((r) => !r.ok);
    if (failed && !failed.ok) return { error: failed.error };
    const [project, draft, structure] = replies.map((r) => (r as { ok: true; value: unknown }).value);
    if (project === undefined) return { effect: { call: "getProject", args: [projectId] } };
    if (draft === undefined) return { effect: { call: "getDraft", args: [projectId] } };
    const { structures, recipes, name } = project as ProjectDetail;
    const newest = <T extends { createdAt: string }>(items: readonly T[]) =>
      [...items].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1);
    // A draft based on an older recipe is not applied.
    const section = (draft as ProjectDraft).recipe as { baseRevisionId: string | null; value: QcDraft } | null;
    const recipeBase = newest(recipes as ProjectDetail["recipes"])?.id ?? null;
    const applied = section && section.baseRevisionId === recipeBase ? section.value : null;
    const chosen = structures.find((s) => s.id === applied?.structureId) ?? newest(structures);
    if (!chosen) return { done: { structure: null, draft: applied, recipeBase, name } };
    if (structure === undefined) return { effect: { call: "getStructure", args: [chosen.id] } };
    return { done: { structure: structure as StructureRevision, draft: applied, recipeBase, name } };
  };
}

export function submitFlow(projectId: string, input: RecipeInput, idempotencyKey: string): Flow<{ to: string }> {
  return (replies) => {
    const failed = replies.find((r) => !r.ok);
    if (failed && !failed.ok) return { error: failed.error };
    const [recipe, job] = replies.map((r) => (r as { ok: true; value: unknown }).value);
    if (recipe === undefined) return { effect: { call: "createRecipe", args: [projectId, input] } };
    if (job === undefined) {
      const body = { recipeId: (recipe as RecipeRevision).id, live: true };
      return { effect: { call: "submitJob", args: [projectId, body, { idempotencyKey }] } };
    }
    return { done: { to: `/quantum/runs/${(job as { attempt: { id: string } }).attempt.id}` } };
  };
}

type Action = {
  run<T>(send: () => Promise<Result<T, ApiError>>, onOk?: (value: T) => void): Promise<void>;
};
type SendOnce = <T>(
  store: Map<string, string>, intent: string, send: (key: string) => Promise<Result<T, ApiError>>,
) => Promise<Result<T, ApiError>>;

export function designerIntents(d: {
  api: Api;
  projectId: string;
  action: Action;
  sendOnce: SendOnce;
  /** Idempotency keys and the submits still in flight, kept across renders. */
  keys: Map<string, string>;
  inFlight: Set<string>;
  navigate(o: { to: string }): unknown;
  setValidation(v: RecipeValidation | null): void;
}) {
  const logged = async <T>(reply: Promise<Result<T, ApiError>>) => {
    const r = await reply;
    if (!r.ok) d.api.log.debug("client_input_rejected", { code: r.error.code, route: "/quantum/projects/:pid/experiments/new" });
    return r;
  };
  return {
    validate(input: RecipeInput) {
      return d.action.run(() => logged(d.api.validateRecipe(d.projectId, input)), (v) => d.setValidation(v));
    },
    // A second click while the first is under way would store a second recipe.
    async submit(input: RecipeInput) {
      const intent = JSON.stringify(input);
      if (d.inFlight.has(intent)) return;
      d.inFlight.add(intent);
      try {
        await d.action.run(
          () => logged(d.sendOnce(d.keys, intent, (key) =>
            runFlow(keeping(key, (e) => perform(d.api, null, e)), submitFlow(d.projectId, input, key)))),
          ({ to }) => void d.navigate({ to }),
        );
      } finally {
        d.inFlight.delete(intent);
      }
    },
  };
}
