import type { WorkbenchShellProps } from "@bstudio/contracts";
import { useId, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import "../atoms/atoms.css";
import "./templates.css";

/** The navigation is a fixed rail from here on; the inspector needs more room. */
const NAV_FIXED = "(min-width: 1024px)";
const INSPECTOR_FIXED = "(min-width: 1280px)";

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (changed) => {
      const media = matchMedia(query);
      media.addEventListener("change", changed);
      return () => media.removeEventListener("change", changed);
    },
    () => matchMedia(query).matches,
  );
}

/** Below the wide width a side panel sits in a modal dialog: Escape closes it and focus returns. */
function Drawer(p: { readonly label: string; readonly side: "left" | "right"; readonly children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className="ui-btn" data-variant="secondary" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
        {p.label}
      </button>
      <dialog
        ref={dialog}
        className="ui-drawer"
        data-side={p.side}
        aria-label={p.label}
        onClick={(e) => {
          if ((e.target as Element).closest("a")) dialog.current?.close();
        }}
      >
        <button type="button" className="ui-btn" data-variant="ghost" onClick={() => dialog.current?.close()}>
          Close
        </button>
        {p.children}
      </dialog>
    </>
  );
}

const MIN = 120;
const MAX = 480;
const STEP = 16;

function BottomPanel(p: { readonly title: string; readonly content: ReactNode }) {
  const [height, setHeight] = useState(240);
  const drag = useRef<{ y: number; height: number } | null>(null);
  const bodyId = useId();
  const resize = (next: number) => setHeight(Math.min(MAX, Math.max(MIN, next)));
  const keyDown = (e: KeyboardEvent) => {
    const sign = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0;
    if (sign === 0) return;
    e.preventDefault();
    resize(height + sign * STEP);
  };
  const move = (e: PointerEvent) => {
    if (drag.current) resize(drag.current.height + drag.current.y - e.clientY);
  };
  return (
    <section className="ui-bottom" aria-label={p.title}>
      <div
        className="ui-separator"
        role="separator"
        tabIndex={0}
        aria-orientation="horizontal"
        aria-label={`Resize ${p.title}`}
        aria-controls={bodyId}
        aria-valuemin={MIN}
        aria-valuemax={MAX}
        aria-valuenow={height}
        onKeyDown={keyDown}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { y: e.clientY, height };
        }}
        onPointerMove={move}
        onPointerUp={() => (drag.current = null)}
      />
      <div id={bodyId} className="ui-bottom-body" tabIndex={0} style={{ height }}>
        {p.content}
      </div>
    </section>
  );
}

export function WorkbenchShell(p: WorkbenchShellProps) {
  const wide = useMedia(NAV_FIXED);
  const roomy = useMedia(INSPECTOR_FIXED);
  const main = useRef<HTMLElement>(null);
  const nav = (
    <nav className="ui-side" aria-label="Main">
      {p.nav}
      {wide && <div className="ui-nav-foot">{p.topBar.queueState}</div>}
    </nav>
  );
  const inspector = p.inspector && (
    <aside className="ui-side" aria-label={p.inspector.title}>
      {p.inspector.content}
    </aside>
  );
  return (
    <div className="ui-shell" data-wide={wide ? "" : undefined}>
      <a
        className="ui-skip"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          main.current?.focus();
        }}
      >
        Skip to content
      </a>
      <header className="ui-header" hidden={wide && !(p.inspector && !roomy)}>
        {!wide && (
          <Drawer label="Menu" side="left">
            {nav}
          </Drawer>
        )}
        <div>{p.topBar.breadcrumb}</div>
        <div className="ui-header-end">
          {!wide && p.topBar.queueState}
          {!roomy && p.inspector && (
            <Drawer label={p.inspector.title} side="right">
              {inspector}
            </Drawer>
          )}
        </div>
      </header>
      {wide && nav}
      <div className="ui-content">
        <main id="main" className="ui-main" tabIndex={-1} ref={main}>
          {p.children}
        </main>
        {p.bottom && <BottomPanel title={p.bottom.title} content={p.bottom.content} />}
      </div>
      {roomy && inspector}
    </div>
  );
}
