import type { AttemptSnapshot } from "@bstudio/contracts";
import type { LiveRun } from "../../../app/editionRegistry.ts";
import { EnergyRunView } from "../ui/EnergyRunView.tsx";

export default function EnergyRun(_props: { run: AttemptSnapshot; live: LiveRun }) {
  return <EnergyRunView />;
}
