import { DocumentationLayout, Link } from "@bstudio/ui";

export function NotFound() {
  return (
    <DocumentationLayout heading="Page not found">
      <p>There is nothing at this address. It may have been deleted.</p>
      <Link href="/">Go to the start page</Link>
    </DocumentationLayout>
  );
}
