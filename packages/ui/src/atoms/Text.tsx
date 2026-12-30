import type { ReactNode } from "react";
import "./atoms.css";

export function Text(p: { readonly muted?: boolean; readonly children: ReactNode }) {
  return <p className={p.muted ? "ui-muted" : "ui-text"}>{p.children}</p>;
}
