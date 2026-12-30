import { lazy, Suspense, useState } from "react";
import { Button } from "@bstudio/ui";
import { EXAMPLES, previewData, type Example } from "../../features/projects/model/examples.ts";
import "./projects.css";

// The 3D code is large and loads after the page.
const StagePreview = lazy(() => import("@bstudio/ui-science").then((m) => ({ default: m.StagePreview })));

// Built once: a new object would make the preview draw again.
const PREVIEWS = new Map(EXAMPLES.map((e) => [e.id, previewData(e)]));

type Props = {
  readonly examples: readonly Example[];
  readonly offline: string | null;
  readonly busy: boolean;
  onRun(example: Example): void;
};

/** One card per example: its real starting structure in 3D, and one button that runs it. */
export function ExampleGallery(p: Props) {
  const [pressed, setPressed] = useState<string | null>(null);
  return (
    <ul className="home-gallery">
      {p.examples.map((e) => (
        <li key={e.id} className="home-card" data-edition={e.edition}>
          <div className="home-preview ui-dark">
            <Suspense fallback={null}>
              <StagePreview label={`${e.title}, starting structure`} data={PREVIEWS.get(e.id) ?? previewData(e)} height="200px" />
            </Suspense>
          </div>
          <div className="home-card-body">
            <h3>{e.title}</h3>
            <p>{e.summary}</p>
            <p className="home-facts">{e.facts}</p>
            <Button
              variant="primary"
              busy={p.busy && pressed === e.id}
              disabled={p.offline !== null || (p.busy && pressed !== e.id)}
              disabledReason={p.offline ?? undefined}
              onPress={() => {
                setPressed(e.id);
                p.onRun(e);
              }}
            >
              <span aria-hidden="true">▶</span> Run live<span className="sr-only">: {e.title}</span>
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}
