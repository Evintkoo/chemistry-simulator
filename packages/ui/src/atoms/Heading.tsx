import type { ReactNode } from "react";
import "./atoms.css";

export function Heading(p: { readonly level: 1 | 2 | 3 | 4; readonly children: ReactNode }) {
  const Tag = `h${p.level}` as const;
  return <Tag className="ui-heading">{p.children}</Tag>;
}
