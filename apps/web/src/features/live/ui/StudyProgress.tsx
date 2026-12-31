// How far a study is, and which of its points will be missing from the curve.
import type { StudyResponse } from "@bstudio/contracts";
import { isTerminal } from "@bstudio/domain-core/attempt";

export function StudyProgress({ points }: { readonly points: StudyResponse["points"] }) {
  const done = points.filter((p) => isTerminal(p.attempt.state)).length;
  const lost = points.filter((p) => isTerminal(p.attempt.state) && (p.attempt.state !== "succeeded" || p.attempt.validity !== "accepted")).length;
  return (
    <>
      <p role="status">{done} of {points.length} runs done</p>
      {lost > 0 && <p>{lost === 1 ? "1 run failed; its point is missing." : `${lost} runs failed; their points are missing.`}</p>}
    </>
  );
}
