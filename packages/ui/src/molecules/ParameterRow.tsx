import type { ParameterRowProps } from "@bstudio/contracts";
import "./molecules.css";

export function ParameterRow(p: ParameterRowProps) {
  return (
    <div className="ui-param" role="group" aria-label={p.label}>
      <span>{p.label}</span>
      <div>{p.children}</div>
    </div>
  );
}
