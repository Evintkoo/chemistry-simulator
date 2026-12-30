import type { AttemptSnapshot } from "@bstudio/contracts";
import type { LiveRun } from "../../../app/editionRegistry.ts";
import { ScanStartView } from "../ui/ScanStartView.tsx";

export default function ScanStart(_props: { run: AttemptSnapshot; live: LiveRun }) {
  return <ScanStartView />;
}
