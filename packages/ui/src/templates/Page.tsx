import type { ReactNode } from "react";
import { Heading } from "../atoms/Heading.tsx";
import "./templates.css";

export type PageProps = { readonly heading: string; readonly actions?: ReactNode; readonly children: ReactNode };

/** The frame shared by the templates: one h1, then the page. The shell owns the landmarks. */
export function Page(p: PageProps & { readonly className?: string }) {
  return (
    <div className={p.className ? `ui-page ${p.className}` : "ui-page"}>
      <div className="ui-page-head">
        <Heading level={1}>{p.heading}</Heading>
        {p.actions}
      </div>
      {p.children}
    </div>
  );
}
