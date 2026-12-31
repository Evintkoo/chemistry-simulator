// Route /materials/studies/:sid: loads the study and shows the component registered for its kind.
import type { ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import type { StudyKind, StudyResponse } from "@bstudio/contracts";
import { isTerminal } from "@bstudio/domain-core/attempt";
import { Spinner, StudyTemplate } from "@bstudio/ui";
import { keys, type ApiError } from "@bstudio/web-client";
import { RouteEmpty, PageError } from "../../../app/errors.tsx";
import { useApi } from "../../../app/providers.tsx";
import { unwrap } from "../../../app/query.ts";
import { studyTitle } from "../../../features/live/model/study.ts";

export type StudyKinds = Partial<Record<StudyKind, ComponentType<{ study: StudyResponse }>>>;

export function Study({ studyId, kinds }: { readonly studyId: string; readonly kinds: StudyKinds }) {
  const api = useApi();
  const study = useQuery({
    queryKey: keys.item("materials", "study", studyId, 0),
    queryFn: ({ signal }) => unwrap(api.getStudy(studyId, { signal })),
    // Points change state while the worker runs them.
    refetchInterval: (query) => (query.state.data?.points.every((p) => isTerminal(p.attempt.state)) ? false : 5000),
  });
  if (study.error) return <PageError heading="Study" error={study.error as unknown as ApiError} onRetry={() => void study.refetch()} />;
  if (!study.data) return <Spinner label="Loading" />;
  const View = kinds[study.data.kind];
  return (
    <StudyTemplate heading={studyTitle(study.data)}>
      {View ? <View study={study.data} /> : <RouteEmpty title="Not available" body="This kind of study has no view here." />}
    </StudyTemplate>
  );
}
