import type { ReactNode } from "react";
import "./atoms.css";

export function Label(p: { readonly htmlFor: string; readonly children: ReactNode }) {
  return <label htmlFor={p.htmlFor}>{p.children}</label>;
}
