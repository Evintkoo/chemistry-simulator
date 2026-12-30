// The structure a run starts from, to show while there is no live picture yet.
import { useQuery } from "@tanstack/react-query";
import type { AttemptSnapshot } from "@bstudio/contracts";
import type { Api } from "@bstudio/web-client";
import type { StageData } from "@bstudio/ui-science";
import { unwrap } from "../../../app/query.ts";
import { structureData } from "../../projects/model/examples.ts";

/** Null until read, and for a resumed run, which starts from its checkpoint instead. */
export function useStartStructure(api: Api, run: AttemptSnapshot | null, wanted: boolean): StageData | null {
  const query = useQuery({
    queryKey: ["live-start", run?.recipeId ?? ""],
    enabled: wanted && run !== null && run.resumeOf === null,
    staleTime: Infinity,
    queryFn: async ({ signal }) => {
      const project = await unwrap(api.getProject(run!.projectId, { signal }));
      const structureId = project.recipes.find((r) => r.id === run!.recipeId)?.structureId;
      if (structureId === undefined) return null;
      return structureData((await unwrap(api.getStructure(structureId, { signal }))).structure);
    },
  });
  return wanted && run?.resumeOf === null ? query.data ?? null : null;
}
