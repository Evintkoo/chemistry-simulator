import type { AttemptSnapshot } from "@bstudio/contracts";
import type { LiveRun } from "../../../app/editionRegistry.ts";
import { ScfRunView } from "../ui/ScfRunView.tsx";

export default function ScfRun(_props: { run: AttemptSnapshot; live: LiveRun }) {
  return <ScfRunView />;
}
