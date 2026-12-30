// The four states every route has: pending, error, not found and empty.
import { DocumentationLayout, EmptyState, ErrorNotice, Spinner } from "@bstudio/ui";
import type { ApiError } from "@bstudio/web-client";
import { NotFound } from "../routes/public/NotFound.tsx";

export const RoutePending = () => <Spinner label="Loading" />;
export const RouteNotFound = () => <NotFound />;
export const RouteEmpty = ({ title, body }: { readonly title: string; readonly body: string }) => <EmptyState title={title} body={body} />;

export function RouteError({ error, onRetry }: { readonly error: ApiError; onRetry?(): void }) {
  if (error.code === "not_found") return <NotFound />;
  const title = error.code === "forbidden" ? "Not allowed" : error.code === "network" ? "Server not reachable" : "Request failed";
  return (
    <ErrorNotice title={title} code={error.code} traceId={error.traceId} issues={error.issues}
      {...(onRetry && error.code !== "forbidden" ? { onRetry } : {})} />
  );
}

/** A whole page that could not be read keeps its h1; RouteError alone is for a part of a page that has one. */
export function PageError({ heading, error, onRetry }: { readonly heading: string; readonly error: ApiError; onRetry?(): void }) {
  if (error.code === "not_found") return <NotFound />;
  return (
    <DocumentationLayout heading={heading}>
      <RouteError error={error} {...(onRetry ? { onRetry } : {})} />
    </DocumentationLayout>
  );
}
