import type { ConfirmActionProps } from "@bstudio/contracts";
import { useId, useRef } from "react";
import { Button } from "../atoms/Button.tsx";
import { Heading } from "../atoms/Heading.tsx";
import { Text } from "../atoms/Text.tsx";
import "./molecules.css";

/** Native dialog: it traps focus, closes on Escape and returns focus to the trigger. */
export function ConfirmAction(p: ConfirmActionProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  return (
    <>
      <Button variant="danger" disabled={p.disabled} disabledReason={p.disabledReason} onPress={() => dialog.current?.showModal()}>
        {p.label}
      </Button>
      <dialog ref={dialog} className="ui-dialog" aria-labelledby={titleId}>
        <div className="ui-stack">
          <span id={titleId}>
            <Heading level={2}>{p.title}</Heading>
          </span>
          <Text>{p.body}</Text>
          <div className="ui-row">
            <Button variant="secondary" onPress={() => dialog.current?.close()}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onPress={() => {
                dialog.current?.close();
                p.onConfirm();
              }}
            >
              {p.label}
            </Button>
          </div>
        </div>
      </dialog>
    </>
  );
}
