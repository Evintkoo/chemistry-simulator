// The sentences of report.md and REPLAY.md that depend on a run's recipe.
type RecipeShape = {
  action?: string;
  method?: string;
  basis?: { name: string };
  integrals?: { provider: string };
  model?: { kind?: string; cutoff_mode?: string; cutoff?: number };
  sampler?: { kind: string };
  definition?: { kind: string };
};

/** What was computed: the quantum method and basis, or the materials model and sampler. */
export function methodLine(config: RecipeShape): string {
  if (config.method !== undefined) return `${config.method}, basis ${config.basis?.name}, ${config.integrals?.provider} integrals`;
  const model = [config.model?.kind, config.model?.cutoff_mode, `cutoff ${config.model?.cutoff}`].filter(Boolean).join(", ");
  const sampler = config.sampler?.kind ?? (config.definition ? `${config.definition.kind} analysis` : config.action);
  return `${model}; ${sampler}`;
}

/**
 * Where the files of one input of a replayed run come from. `sha256` is the source run's manifest
 * digest, null when that run has been purged; `included` says whether it is in the same package.
 */
export function replayInputLine(name: string, attemptId: string, sha256: string | null, included: boolean): string {
  const start = `- inputs/${name}/: run ${attemptId}`;
  if (sha256 === null) return `${start}, which has been purged; it cannot be exported any more.`;
  const where = included
    ? `it is in this package under attempt-${attemptId}/`
    : `export it by selecting run ${attemptId} in the export dialog, or POST /api/v1/exports ` +
      `{"attemptIds":["${attemptId}"]}; its files are then under attempt-${attemptId}/`;
  return `${start}, manifest.json sha256 ${sha256}; ${where}.`;
}
