import { lazy, Suspense, useEffect, useState } from "react";
import { Button } from "@bstudio/ui";
import type { StageData } from "@bstudio/ui-science";
import { EXAMPLES, previewData, type Example } from "../../features/projects/model/examples.ts";
import { FRAMES, loadPreview } from "../../features/projects/previews/previews.ts";
import "./projects.css";

// The 3D code is large and loads after the page.
// The module itself, not the package barrel: the barrel would bring the charts with it, and the home page needs none.
const StagePreview = lazy(() =>
  import("../../../../../packages/ui-science/src/stage/StagePreview.tsx").then((m) => ({ default: m.StagePreview })));

// Built once: a new object would make the preview draw again.
const PREVIEWS = new Map(EXAMPLES.map((e) => [e.id, previewData(e)]));

type Props = {
  readonly examples: readonly Example[];
  readonly offline: string | null;
  readonly busy: boolean;
  onRun(example: Example): void;
  onSetUp(example: Example): void;
};

function Preview({ example }: { readonly example: Example }) {
  const [recorded, setRecorded] = useState<StageData | null>(null);
  useEffect(() => {
    const url = FRAMES[example.id];
    if (url) void loadPreview(url).then(setRecorded);
  }, [example.id]);
  const data = recorded ?? PREVIEWS.get(example.id) ?? previewData(example);
  return (
    <Suspense fallback={null}>
      <StagePreview label={`${example.title}, preview`} data={data} height="200px" />
    </Suspense>
  );
}

/** One card per example: what it looks like in 3D, run it live, or set it up first. */
export function ExampleGallery(p: Props) {
  const [pressed, setPressed] = useState<string | null>(null);
  return (
    <ul className="home-gallery">
      {p.examples.map((e) => (
        <li key={e.id} className="home-card" data-edition={e.edition}>
          <div className="home-preview ui-dark">
            <Preview example={e} />
          </div>
          <div className="home-card-body">
            <h3>{e.title}</h3>
            <p>{e.summary}</p>
            <p className="home-facts">{e.facts}</p>
            <div className="ui-row">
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
              <Button variant="ghost" disabled={p.offline !== null || p.busy} disabledReason={p.offline ?? undefined} onPress={() => p.onSetUp(e)}>
                Set up<span className="sr-only">: {e.title}</span>
              </Button>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
