// The 256-atom tutorial: a project, its lattice and the NVE settings as a draft (decision E2).
import type { ProjectDetail, StructureRevision } from "@bstudio/contracts";
import type { Result } from "@bstudio/domain-core";
import { buildLattice } from "@bstudio/domain-core/structure";
import type { Api, ApiError } from "@bstudio/web-client";
import { perform, runFlow, type Flow } from "../../app/flow.ts";
import { EXAMPLES, projectName } from "../../features/projects/model/examples.ts";
import { starterNve } from "./model/templates.ts";

/** The gallery card the tutorial is the same calculation as: its title names the project. */
const crystal = EXAMPLES.find((e) => e.starterId === "lj-256")!;

export function tutorialFlow(): Flow<{ to: string }> {
  return (replies) => {
    const failed = replies.find((r) => !r.ok);
    if (failed && !failed.ok) return { error: failed.error };
    const [project, structure, draft] = replies.map((r) => (r.ok ? r.value : undefined));
    if (!project) return { effect: { call: "createProject", args: [{ name: projectName(crystal, new Date()), edition: "materials" }] } };
    const pid = (project as ProjectDetail).id;
    if (!structure) {
      const built = buildLattice({ kind: "fcc", cells: [4, 4, 4], density: 0.8 });
      if (!built.ok) throw new Error(built.error.message);
      return { effect: { call: "createStructure", args: [pid, { source: "inline", structure: built.value, parentId: null }] } };
    }
    if (!draft) {
      const recipe = { baseRevisionId: (structure as StructureRevision).id, value: starterNve };
      // 0: the project has no draft yet.
      return { effect: { call: "putDraft", args: [pid, { structure: null, recipe }, { ifMatch: 0 }] } };
    }
    return { done: { to: `/materials/projects/${pid}/experiments/new` } };
  };
}

export function startTutorial(api: Api): Promise<Result<{ to: string }, ApiError>> {
  return runFlow((e) => perform(api, null, e), tutorialFlow());
}
