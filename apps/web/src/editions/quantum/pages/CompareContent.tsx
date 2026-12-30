import type { ComparisonResponse } from "@bstudio/contracts";
import { CompareView } from "../ui/CompareView.tsx";

export default function CompareContent(_props: { comparison: ComparisonResponse }) {
  return <CompareView />;
}
