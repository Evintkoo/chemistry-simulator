import type { EditorTemplateProps } from "@bstudio/contracts";
import { useRef } from "react";
import "../atoms/atoms.css";
import { Page } from "./Page.tsx";

export function EditorTemplate(p: EditorTemplateProps) {
  const viewport = useRef<HTMLDivElement>(null);
  return (
    <Page heading={p.heading} actions={p.toolbar}>
      <div className="ui-editor">
        <div className="ui-viewport-slot" ref={viewport}>
          <button type="button" className="ui-btn ui-phone-only" data-variant="secondary" onClick={() => void viewport.current?.requestFullscreen()}>
            Full screen
          </button>
          {p.viewport}
        </div>
        <div>{p.table}</div>
      </div>
    </Page>
  );
}
