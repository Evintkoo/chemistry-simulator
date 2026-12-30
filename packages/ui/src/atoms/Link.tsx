import type { ReactNode } from "react";
import "./atoms.css";

export function Link(p: { readonly href: string; readonly children: ReactNode }) {
  return (
    <a className="ui-link" href={p.href}>
      {p.children}
    </a>
  );
}
