// How far a study is, and which of its points will be missing from the curve.
import { useQuery } from "@tanstack/react-query";
import type { StudyResponse } from "@bstudio/contracts";
import { isTerminal } from "@bstudio/domain-core/attempt";
import { useApi } from "../../../app/providers.tsx";
import { attemptQuery } from "../../results/api/queries.ts";
import { waitingPoint } from "../model/study.ts";

// The queue has one slot: a study waits while a live run of something else is on, which its page must say.
function Waiting({ id, own }: { readonly id: string; readonly own: ReadonlySet<string> }) {
  const api = useApi();
  const attempt = useQuery({ ...attemptQuery(api, id), refetchInterval: 2000 });
  const holds = attempt.data?.waitingFor;
  if (!holds || own.has(holds.attemptId)) return null;
  return (
    <p role="status">
      Waiting for a live run of {holds.projectName} to finish{holds.paused ? ", which is paused" : ""}.{" "}
      <a href={`/${holds.edition}/runs/${holds.attemptId}`}>Open that run</a>
    </p>
  );
}

export function StudyProgress({ points }: { readonly points: StudyResponse["points"] }) {
  const waiting = waitingPoint({ points });
  const done = points.filter((p) => isTerminal(p.attempt.state)).length;
  const lost = points.filter((p) => isTerminal(p.attempt.state) && (p.attempt.state !== "succeeded" || p.attempt.validity !== "accepted")).length;
  return (
    <>
      <p role="status">{done} of {points.length} runs done</p>
      {waiting && <Waiting id={waiting} own={new Set(points.map((p) => p.attempt.id))} />}
      {lost > 0 && <p>{lost === 1 ? "1 run failed; its point is missing." : `${lost} runs failed; their points are missing.`}</p>}
    </>
  );
}
