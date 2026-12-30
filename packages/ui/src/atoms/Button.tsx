import type { ButtonProps } from "@bstudio/contracts";
import { useId, type MouseEvent } from "react";
import "./atoms.css";

// aria-disabled rather than disabled: the button stays focusable, so its reason can be read.
export function Button(p: ButtonProps) {
  const reasonId = useId();
  const blocked = p.disabled === true || p.busy === true;
  const reason = p.disabled ? p.disabledReason : undefined;
  const click = (e: MouseEvent) => {
    if (blocked) e.preventDefault();
    else p.onPress();
  };
  return (
    <>
      <button
        type={p.type ?? "button"}
        className="ui-btn"
        data-variant={p.variant}
        data-size={p.size ?? "md"}
        aria-disabled={blocked || undefined}
        aria-busy={p.busy || undefined}
        aria-describedby={reason === undefined ? undefined : reasonId}
        onClick={click}
      >
        {p.busy && <span className="ui-spinner" aria-hidden="true" />}
        {p.children}
      </button>
      {reason !== undefined && (
        <span id={reasonId} className="ui-muted">
          {reason}
        </span>
      )}
    </>
  );
}
