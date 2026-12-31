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

export type GalleryProps = {
  readonly examples: readonly Example[];
  readonly offline: string | null;
  readonly busy: boolean;
  /** Why the last start of an example failed. */
  readonly failure?: { readonly exampleId: string; readonly reason: string } | null;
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
      <StagePreview label={`${example.title}, preview`} data={data} height="100%" />
    </Suspense>
  );
}

const GROUPS = [
  { edition: "materials", title: "Atoms in a box" },
  { edition: "quantum", title: "Molecules" },
] as const;

/** One card per example, by kind: what it looks like in 3D, run it live, or set it up first. */
export function ExampleGallery(p: GalleryProps) {
  const [pressed, setPressed] = useState<string | null>(null);
  const [all, setAll] = useState<ReadonlySet<string>>(new Set());
  // Drawing a preview takes the main thread for a while, so they are drawn one after another: the page stays in touch
  // with the server and answers presses in between.
  const [drawn, setDrawn] = useState(1);
  useEffect(() => {
    if (drawn >= p.examples.length) return;
    const timer = window.setTimeout(() => setDrawn(drawn + 1), 100);
    return () => window.clearTimeout(timer);
  }, [drawn, p.examples.length]);
  const run = (e: Example) => {
    setPressed(e.id);
    p.onRun(e);
  };
  return (
    <>
      {GROUPS.map((group) => {
        const examples = p.examples.filter((e) => e.edition === group.edition);
        if (examples.length === 0) return null;
        return (
          <section key={group.edition} className="home-section" aria-label={group.title}>
            <h2>{group.title}</h2>
            <ul className="home-gallery" data-all={all.has(group.edition) ? "" : undefined}>
              {examples.map((e) => (
                <li key={e.id} className="home-card" data-edition={e.edition}>
                  <div className="home-preview ui-dark">
                    {p.examples.indexOf(e) < drawn && <Preview example={e} />}
                  </div>
                  <div className="home-card-body">
                    <h3>{e.title}</h3>
                    <p>{e.summary}</p>
                    <p className="home-facts">{e.facts}</p>
                    {p.failure?.exampleId === e.id && (
                      <p className="home-card-error" role="alert">
                        Could not start this example. {p.failure.reason}{" "}
                        <button type="button" className="ui-btn" data-variant="secondary" data-size="sm" onClick={() => run(e)}>
                          Try again
                        </button>
                      </p>
                    )}
                    <div className="ui-row">
                      <Button
                        variant="primary"
                        busy={p.busy && pressed === e.id}
                        disabled={p.offline !== null || (p.busy && pressed !== e.id)}
                        disabledReason={p.offline ?? undefined}
                        onPress={() => run(e)}
                      >
                        {p.busy && pressed === e.id ? "Starting…" : <><span aria-hidden="true">▶</span> Run live</>}
                        <span className="sr-only">: {e.title}</span>
                      </Button>
                      <Button variant="ghost" disabled={p.offline !== null || p.busy} disabledReason={p.offline ?? undefined} onPress={() => p.onSetUp(e)}>
                        Set up<span className="sr-only">: {e.title}</span>
                      </Button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            {examples.length > 2 && !all.has(group.edition) && (
              <button type="button" className="ui-btn home-more" data-variant="secondary" onClick={() => setAll(new Set([...all, group.edition]))}>
                More examples<span className="sr-only">: {group.title}</span>
              </button>
            )}
          </section>
        );
      })}
    </>
  );
}
