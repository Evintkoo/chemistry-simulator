import type { EmptyStateProps } from "@bstudio/contracts";
import { Heading } from "../atoms/Heading.tsx";
import { Text } from "../atoms/Text.tsx";
import "./molecules.css";

export function EmptyState(p: EmptyStateProps) {
  return (
    <div className="ui-stack ui-empty">
      <Heading level={2}>{p.title}</Heading>
      <Text>{p.body}</Text>
      {p.action}
    </div>
  );
}
