// The curves and speeds of an ended run; a run whose files cannot be read simply shows none.
import { useQuery } from "@tanstack/react-query";
import type { ArtifactListResponse, AttemptSnapshot } from "@bstudio/contracts";
import { keys } from "@bstudio/web-client";
import { perform, runFlow } from "../../../app/flow.ts";
import { useApi, useArtifactClient } from "../../../app/providers.tsx";
import { unwrap } from "../../../app/query.ts";
import { storedFlow, type Stored } from "../model/stored.ts";

export function useStored(run: Pick<AttemptSnapshot, "id" | "state" | "edition">, list: ArtifactListResponse | undefined): Stored | null {
  const api = useApi();
  const client = useArtifactClient();
  const read = useQuery({
    queryKey: keys.item(run.edition, "stored", run.id, run.state),
    queryFn: ({ signal }) => unwrap(runFlow((e) => perform(api, client, e, signal), storedFlow(list!))),
    enabled: list !== undefined,
  });
  return read.data ?? null;
}
