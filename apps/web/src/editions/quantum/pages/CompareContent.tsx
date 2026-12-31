import { useMemo } from "react";
import type { ComparisonResponse } from "@bstudio/contracts";
import { useAction } from "../../../app/useAction.ts";
import { useFlow } from "../../../app/useFlow.ts";
import { compareFlow } from "../model/comparePage.ts";
import { CompareView } from "../ui/CompareView.tsx";

export default function CompareContent({ comparison, names }: { comparison: ComparisonResponse; names: readonly string[] }) {
  const action = useAction();
  const data = useFlow(useMemo(() => compareFlow(comparison), [comparison]));
  return <CompareView names={names} data={data} onReload={action.reload} />;
}
