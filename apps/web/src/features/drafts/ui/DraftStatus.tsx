// What both designers and the editors say about the server draft, and the guard against leaving it behind.
import { useBlocker, useRouter } from "@tanstack/react-router";
import { Button, SaveState } from "@bstudio/ui";
import type { ServerDraft } from "../application/useServerDraft.ts";

function Blocker({ sync }: { readonly sync: ServerDraft }) {
  const blocker = useBlocker({
    withResolver: true,
    // Reloads and closed tabs are the sync's own `beforeunload`.
    enableBeforeUnload: false,
    // What was typed is sent first; only what the server then does not hold is worth a question.
    shouldBlockFn: async ({ current, next }) => current.pathname !== next.pathname && (await sync.settled()) !== "saved",
  });
  if (blocker.status !== "blocked") return null;
  return (
    <div className="ui-card ui-notice ui-row" role="alertdialog" aria-label="Unsaved changes">
      <span>The last changes are not saved. Leaving drops them.</span>
      <Button variant="secondary" onPress={blocker.reset}>Stay</Button>
      <Button variant="danger" onPress={blocker.proceed}>Leave</Button>
    </div>
  );
}

/** Holds an in-app navigation while the draft has changes the server does not hold. */
export function LeaveGuard({ sync }: { readonly sync: ServerDraft }) {
  // A view rendered alone, as in its own tests, has no router and nowhere to go.
  const router = useRouter({ warn: false });
  return router ? <Blocker sync={sync} /> : null;
}

/** The save state, the two ways out of a conflict, a retry after a failure, and the leave guard. */
export function DraftStatus({ sync, onUseServer }: { readonly sync: ServerDraft; onUseServer(): void }) {
  const status = sync.state.status;
  return (
    <>
      <SaveState state={status} />
      {status === "conflict" && (
        <div className="ui-card ui-notice ui-row" role="alert">
          <span>The draft was changed elsewhere.</span>
          <Button variant="secondary" onPress={onUseServer}>Use server draft</Button>
          <Button variant="secondary" onPress={sync.keepMine}>Keep mine</Button>
        </div>
      )}
      {status === "failed" && (
        <div className="ui-card ui-notice ui-row" role="alert">
          <span>The draft could not be saved.</span>
          <Button variant="secondary" onPress={sync.flush}>Retry saving</Button>
        </div>
      )}
      <LeaveGuard sync={sync} />
    </>
  );
}
