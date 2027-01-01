import type { ExportDialogProps } from "@bstudio/contracts";
import { useEffect, useId, useRef } from "react";
import { Button } from "../atoms/Button.tsx";
import { Code } from "../atoms/Code.tsx";
import { Heading } from "../atoms/Heading.tsx";
import { Link } from "../atoms/Link.tsx";
import "./organisms.css";

const STATUS: Record<ExportDialogProps["status"], string> = {
  idle: "",
  queued: "Export queued",
  running: "Exporting",
  succeeded: "Export ready",
  failed: "Export failed",
  expired: "Export expired",
};

export function ExportDialog(p: ExportDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    // An effect runs after the dialog is there, so the ref is set.
    const node = dialog.current!;
    // close() hands focus back to whatever had it before showModal().
    if (p.open && !node.open) node.showModal();
    else if (!p.open && node.open) node.close();
  }, [p.open]);
  const busy = p.status === "queued" || p.status === "running";
  const none = !p.attempts.some((a) => a.selected);
  return (
    <dialog
      ref={dialog}
      className="ui-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        p.onClose();
      }}
    >
      <div className="ui-stack">
        <span id={titleId}>
          <Heading level={2}>Export runs</Heading>
        </span>
        <ul className="ui-plain">
          {p.attempts.map((a) => (
            <li key={a.id}>
              <label className="ui-check">
                <input type="checkbox" checked={a.selected} onChange={() => p.onToggle(a.id)} />
                {a.label}
              </label>
            </li>
          ))}
        </ul>
        <span role="status">{STATUS[p.status]}</span>
        {p.status === "succeeded" && p.href !== null && <Link href={p.href}>Download ZIP</Link>}
        {p.status === "succeeded" && p.sha256 !== null && <Code>{p.sha256}</Code>}
        <div className="ui-row">
          <Button variant="primary" busy={busy} disabled={none} disabledReason="Select at least one run" onPress={p.onStart}>
            Start export
          </Button>
          <Button variant="secondary" onPress={p.onClose}>
            Close
          </Button>
        </div>
      </div>
    </dialog>
  );
}
