import type { ViewportToolbarProps } from "@bstudio/contracts";
import "../atoms/atoms.css";
import "./molecules.css";

export function ViewportToolbar(p: ViewportToolbarProps) {
  return (
    <div className="ui-row" role="toolbar" aria-label="Viewport">
      {p.actions.map((a) => (
        <button
          key={a.id}
          type="button"
          className="ui-btn"
          data-variant="secondary"
          aria-label={a.label}
          title={a.label}
          aria-pressed={a.pressed}
          aria-disabled={a.disabled || undefined}
          onClick={() => {
            if (!a.disabled) p.onAction(a.id);
          }}
        >
          <span aria-hidden="true">{a.icon}</span>
        </button>
      ))}
    </div>
  );
}
