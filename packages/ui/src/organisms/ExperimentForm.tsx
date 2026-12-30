import type { ReactNode } from "react";
import type { ExperimentFormProps } from "@bstudio/contracts";
import { Button } from "../atoms/Button.tsx";
import { Heading } from "../atoms/Heading.tsx";
import { ResourceEstimateCard } from "../molecules/ResourceEstimateCard.tsx";
import "./organisms.css";

/** Moves focus to the field named by an issue path, opening an advanced section around it. */
function focusField(path: string): void {
  const field = document.getElementById(path);
  field?.closest("details")?.setAttribute("open", "");
  field?.focus();
}

export function ExperimentForm(p: ExperimentFormProps & {
  /** Minor actions beside Run, and what they answered. */
  readonly secondary?: ReactNode;
}) {
  const reason = p.blockedReason ?? (p.issues.length > 0 ? "Fix the listed problems first" : null);
  return (
    <form className="ui-panel" noValidate onSubmit={(e) => e.preventDefault()}>
      {p.sections.map((s) =>
        s.advanced ? (
          <details key={s.id}>
            <summary>{s.title}</summary>
            {s.content}
          </details>
        ) : (
          <section key={s.id} className="ui-stack">
            <Heading level={2}>{s.title}</Heading>
            {s.content}
          </section>
        ),
      )}
      {p.issues.length > 0 && (
        <ul className="ui-plain" aria-label="Problems">
          {p.issues.map((i) => (
            <li key={`${i.path} ${i.code}`}>
              <button type="button" className="ui-btn" data-variant="danger" onClick={() => focusField(i.path)}>
                {i.message}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="ui-run-bar">
        <Button variant="primary" busy={p.submitting} disabled={reason !== null} disabledReason={reason ?? undefined} onPress={p.onSubmit}>
          Run live
        </Button>
        {p.secondary}
      </div>
      {/* After the button, so that running does not need a scroll. */}
      <ResourceEstimateCard {...p.estimate} />
    </form>
  );
}
