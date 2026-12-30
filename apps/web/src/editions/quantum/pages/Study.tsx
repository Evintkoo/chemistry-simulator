import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { keys, sendOnce } from "@bstudio/web-client";
import { download, figureName } from "../../../app/editionKit.ts";
import { perform, runFlow } from "../../../app/flow.ts";
import { useApi, useArtifactClient } from "../../../app/providers.tsx";
import { useAction } from "../../../app/useAction.ts";
import { toViewState } from "../model/result.ts";
import { studyFlow, studyPoll } from "../model/scanPage.ts";
import { StudyView } from "../ui/StudyView.tsx";

export default function Study({ studyId }: { studyId: string }) {
  const api = useApi();
  const client = useArtifactClient();
  const action = useAction();
  const [intents] = useState(() => new Map<string, string>());
  const study = useQuery({
    queryKey: keys.item("quantum", "study", studyId, 0),
    queryFn: ({ signal }) => runFlow((e) => perform(api, client, e, signal), studyFlow(studyId)),
    refetchInterval: (q) => studyPoll(q.state.data),
  });

  return (
    <StudyView data={toViewState(study)} actionError={action.error} onReload={action.reload}
      onRetry={(attemptId) => void action.run(
        () => sendOnce(intents, `retry:${attemptId}`, (idempotencyKey) => api.retryAttempt(attemptId, { idempotencyKey })),
      )}
      onDownload={(data, ext) => {
        api.log.debug("client_figure_exported", { code: ext, route: "/quantum/studies/:sid" });
        download(data, figureName(studyId, "bond-scan", ext));
      }} />
  );
}
