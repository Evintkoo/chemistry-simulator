import type { AttemptState, ScientificStudyPanelProps } from "@bstudio/contracts";
import { Button } from "../atoms/Button.tsx";
import { Heading } from "../atoms/Heading.tsx";
import { Link } from "../atoms/Link.tsx";
import { Text } from "../atoms/Text.tsx";
import { STATE_WORDS } from "../molecules/RunStatus.tsx";
import { ValidityBadge } from "../molecules/ValidityBadge.tsx";
import "./organisms.css";

export function ScientificStudyPanel(p: ScientificStudyPanelProps) {
  const points = p.points.filter((x) => p.filter === "all" || x.state === p.filter);
  return (
    <section className="ui-panel" aria-label={p.title}>
      <Heading level={2}>{p.title}</Heading>
      {p.statisticNote && <Text muted>{p.statisticNote}</Text>}
      <Text>Excluded points: {p.excluded}</Text>
      <label>
        State{" "}
        <select className="ui-input" value={p.filter} onChange={(e) => p.onFilter(e.target.value as AttemptState | "all")}>
          <option value="all">All</option>
          {Object.entries(STATE_WORDS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <ul className="ui-plain" aria-label="Points">
        {points.map((x) => (
          <li key={x.index} className="ui-row">
            <Link href={x.href}>{x.label}</Link>
            <span>{STATE_WORDS[x.state]}</span>
            {x.validity !== null && <ValidityBadge status={x.validity} />}
            {p.canRetry && x.state !== "succeeded" && (
              <Button variant="secondary" size="sm" onPress={() => p.onRetry(x.index)}>
                Retry
              </Button>
            )}
          </li>
        ))}
      </ul>
      {p.children}
    </section>
  );
}
