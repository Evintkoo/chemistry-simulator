import type { FormFieldProps } from "@bstudio/contracts";
import { ErrorText } from "../atoms/ErrorText.tsx";
import { Label } from "../atoms/Label.tsx";
import { Text } from "../atoms/Text.tsx";
import "./molecules.css";

export function FormField(p: FormFieldProps) {
  const helpId = `${p.id}-help`;
  const errorId = `${p.id}-error`;
  const describedBy = [p.help && helpId, p.error && errorId].filter(Boolean).join(" ");
  return (
    <div className="ui-stack">
      <Label htmlFor={p.id}>{p.label}</Label>
      {p.children({ id: p.id, describedBy, invalid: Boolean(p.error) })}
      {p.help && (
        <span id={helpId}>
          <Text muted>{p.help}</Text>
        </span>
      )}
      {p.error && <ErrorText id={errorId}>{p.error}</ErrorText>}
    </div>
  );
}
