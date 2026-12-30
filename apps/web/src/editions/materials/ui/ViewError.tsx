// A view sits inside a page that already has its h1, so a failed read is a notice, never the not-found page.
import { ErrorNotice } from "@bstudio/ui";
import type { ApiError } from "@bstudio/web-client";

export function ViewError({ error, onRetry }: { readonly error: ApiError; onRetry?(): void }) {
  return (
    <ErrorNotice title={error.code === "network" ? "Server not reachable" : "This view could not be read"} code={error.code}
      traceId={error.traceId} issues={error.issues} {...(onRetry ? { onRetry } : {})} />
  );
}
