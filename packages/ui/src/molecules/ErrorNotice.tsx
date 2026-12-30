import type { ErrorNoticeProps } from "@bstudio/contracts";
import { Button } from "../atoms/Button.tsx";
import { Code } from "../atoms/Code.tsx";
import "./molecules.css";

export function ErrorNotice(p: ErrorNoticeProps) {
  return (
    <div className="ui-card ui-notice ui-stack" role="alert">
      <strong>{p.title}</strong>
      <span>
        Code <Code>{p.code}</Code>
      </span>
      {p.traceId !== null && (
        <span>
          Trace <Code>{p.traceId}</Code>
        </span>
      )}
      {p.issues && p.issues.length > 0 && (
        <ul className="ui-num-list">
          {p.issues.map((i) => (
            <li key={`${i.path} ${i.code}`}>{i.message}</li>
          ))}
        </ul>
      )}
      {p.onRetry && (
        <Button variant="secondary" onPress={p.onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}
