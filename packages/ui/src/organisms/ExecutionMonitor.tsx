import type { ExecutionMonitorProps } from "@bstudio/contracts";
import { Button } from "../atoms/Button.tsx";
import { Heading } from "../atoms/Heading.tsx";
import { Text } from "../atoms/Text.tsx";
import { UnitText } from "../atoms/UnitText.tsx";
import { NetworkStatus } from "../molecules/NetworkStatus.tsx";
import { RunStatus } from "../molecules/RunStatus.tsx";
import "./organisms.css";

export function ExecutionMonitor(p: ExecutionMonitorProps) {
  const events = [...new Map(p.events.map((e) => [e.seq, e])).values()].sort((a, b) => a.seq - b.seq);
  return (
    <section className="ui-panel" aria-label="Execution">
      <RunStatus state={p.state} phase={p.phase} progress={p.progress} />
      <NetworkStatus {...p.network} />
      {p.lastMetrics.length > 0 && (
        <dl className="ui-dl">
          {p.lastMetrics.map((m) => (
            <div key={m.label} style={{ display: "contents" }}>
              <dt>{m.label}</dt>
              <dd>
                <UnitText value={m.value} unit={m.unit} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      <div className="ui-row">
        {p.canCancel && (
          <Button variant="danger" onPress={p.onCancel}>
            Cancel
          </Button>
        )}
        {p.canRetry && (
          <Button variant="secondary" onPress={p.onRetry}>
            Retry
          </Button>
        )}
        {p.canResume && (
          <Button variant="primary" onPress={p.onResume}>
            Resume
          </Button>
        )}
      </div>
      {p.denyReason !== null && <Text muted>{p.denyReason}</Text>}
      <Heading level={2}>Events</Heading>
      <ol className="ui-plain" aria-label="Events">
        {events.map((e) => (
          <li key={e.seq}>{e.text}</li>
        ))}
      </ol>
    </section>
  );
}
