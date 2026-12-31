// The offer to take up settings that were changed earlier and never run.
import { useQuery } from "@tanstack/react-query";
import { Button } from "@bstudio/ui";
import { keys } from "@bstudio/web-client";
import { useApi } from "../../../app/providers.tsx";
import { unwrap } from "../../../app/query.ts";
import { unfinished } from "../model/unfinished.ts";

export function UnfinishedChanges<T extends object>({ projectId, settings, onUse }: {
  readonly projectId: string; readonly settings: T; onUse(saved: T): void;
}) {
  const api = useApi();
  // A draft that cannot be read offers nothing: the setup of the run serves.
  const draft = useQuery({
    queryKey: keys.item("all", "draft", projectId, 0),
    queryFn: ({ signal }) => unwrap(api.getDraft(projectId, { signal })),
  });
  const saved = unfinished(draft.data, settings);
  if (!saved) return null;
  return (
    <p className="setup-changed">
      <span>You have changes that were never run.</span>
      <Button variant="secondary" onPress={() => onUse(saved)}>Use my unfinished changes</Button>
    </p>
  );
}
