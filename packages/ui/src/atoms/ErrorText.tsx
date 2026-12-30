import type { ReactNode } from "react";
import "./atoms.css";

export function ErrorText(p: { readonly id: string; readonly children: ReactNode }) {
  return (
    <p id={p.id} role="alert" className="ui-error">
      {p.children}
    </p>
  );
}
