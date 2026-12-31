// What a study page is called, and when it is worth asking what holds its runs up.
import type { StudyResponse } from "@bstudio/contracts";

export function studyTitle(study: StudyResponse): string {
  const temperatures = new Set(study.points.map((p) => p.label.temperature));
  const question = study.kind === "vacancy" ? "What does one missing atom cost?"
    : study.kind === "bond_scan" ? "How does energy change with bond length?"
    : `How does energy change with ${temperatures.size > 1 ? "temperature" : "density"}?`;
  const name = study.points[0]?.attempt.projectName;
  return name ? `${name}: ${question}` : question;
}

/** The queued run to ask about, while none of the study's runs is going. */
export function waitingPoint(study: Pick<StudyResponse, "points">): string | null {
  if (study.points.some((p) => ["starting", "running", "cancelling", "finalizing"].includes(p.attempt.state))) return null;
  return study.points.find((p) => p.attempt.state === "queued")?.attempt.id ?? null;
}
