import { Page, type PageProps } from "./Page.tsx";

export function DocumentationLayout(p: PageProps) {
  return <Page {...p} className="ui-docs" />;
}
