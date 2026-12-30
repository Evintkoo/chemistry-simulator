import type { ProgressProps } from "@bstudio/contracts";
import "./atoms.css";

/** `value` is a fraction from 0 to 1; null means the server sent no progress. */
export function Progress(p: ProgressProps) {
  return (
    <div
      className="ui-progress"
      role="progressbar"
      aria-label={p.label}
      aria-valuemin={0}
      aria-valuemax={1}
      aria-valuenow={p.value ?? undefined}
      data-indeterminate={p.value === null ? "" : undefined}
    >
      <span style={p.value === null ? undefined : { width: `${p.value * 100}%` }} />
    </div>
  );
}
