import { ErrorNotice } from "@bstudio/ui";
import type { ApiError } from "@bstudio/web-client";

// A 409 means someone else changed the row: offer a reload, never overwrite.
export function ActionError({ error, onReload }: { readonly error: ApiError | null; onReload(): void }) {
  if (!error) return null;
  return (
    <ErrorNotice title={error.code === "conflict" ? "Changed elsewhere. Reload to see the current version." : "The action failed"}
      code={error.code} traceId={error.traceId} issues={error.issues} onRetry={onReload} />
  );
}
