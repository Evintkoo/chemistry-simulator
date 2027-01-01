import { useEffect, useId, useRef, type ReactNode } from "react";
import "../atoms/atoms.css";
import "./sheet.css";

export type SheetProps = {
  readonly open: boolean;
  readonly title: string;
  /** Called by the Close button, Escape and a click beside the sheet. */
  onClose(): void;
  readonly side?: "right" | "bottom" | "center";
  readonly children: ReactNode;
  /** Actions that stay visible under the scrolling body. */
  readonly footer?: ReactNode;
};

/** A modal drawer or dialog. The native dialog traps focus and gives it back on close. */
export function Sheet(p: SheetProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    // An effect runs after the dialog is there, so the ref is set.
    const node = dialog.current!;
    if (p.open && !node.open) node.showModal();
    else if (!p.open && node.open) node.close();
  }, [p.open]);
  return (
    <dialog
      ref={dialog}
      className="ui-sheet"
      data-side={p.side ?? "right"}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        p.onClose();
      }}
      onClick={(e) => {
        if (e.target === dialog.current) p.onClose();
      }}
    >
      {p.open && (
        <>
          <div className="ui-sheet-head">
            <h2 id={titleId}>{p.title}</h2>
            <button type="button" className="ui-btn" data-variant="ghost" onClick={p.onClose}>
              Close
            </button>
          </div>
          <div className="ui-sheet-body">{p.children}</div>
          {p.footer && <div className="ui-sheet-foot">{p.footer}</div>}
        </>
      )}
    </dialog>
  );
}
