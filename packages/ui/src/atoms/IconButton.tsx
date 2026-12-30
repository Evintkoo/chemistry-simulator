import type { IconButtonProps } from "@bstudio/contracts";
import { useId, type MouseEvent } from "react";
import "./atoms.css";

export function IconButton(p: IconButtonProps) {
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
        aria-label={p.label}
        title={reason ?? p.label}
        aria-disabled={blocked || undefined}
        aria-busy={p.busy || undefined}
        aria-describedby={reason === undefined ? undefined : reasonId}
        onClick={click}
      >
        <span aria-hidden="true">{p.busy ? <span className="ui-spinner" /> : p.icon}</span>
      </button>
      {reason !== undefined && (
        <span id={reasonId} className="sr-only">
          {reason}
        </span>
      )}
    </>
  );
}
