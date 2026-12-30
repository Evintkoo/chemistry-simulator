// What the structure lab and the designer read first: the newest committed revision and the draft of the project.
import type { ProjectDetail, ProjectDraft, StructureRevision } from "@bstudio/contracts";
import type { Flow } from "../../../app/flow.ts";

export type LoadedStructure = { base: StructureRevision | null; draft: ProjectDraft };

export function structureFlow(projectId: string): Flow<LoadedStructure> {
  return (replies) => {
    const [project, ...rest] = replies;
    if (!project) return { effect: { call: "getProject", args: [projectId] } };
    if (!project.ok) return { error: project.error };
    const newest = [...(project.value as ProjectDetail).structures].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1);
    const wanted = newest ? 2 : 1;
    const failed = rest.find((r) => !r.ok);
    if (failed && !failed.ok) return { error: failed.error };
    if (newest && !rest[0]) return { effect: { call: "getStructure", args: [newest.id] } };
    if (rest.length < wanted) return { effect: { call: "getDraft", args: [projectId] } };
    const value = (i: number) => (rest[i] as { value: unknown }).value;
    return { done: { base: newest ? value(0) as StructureRevision : null, draft: value(wanted - 1) as ProjectDraft } };
  };
}
