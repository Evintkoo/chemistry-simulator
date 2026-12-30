import type { ReactNode } from "react";
import "./atoms.css";

export function Code(p: { readonly children: ReactNode }) {
  return <code className="ui-code">{p.children}</code>;
}
