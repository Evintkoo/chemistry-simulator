// "Study" beside a run: a sheet that starts several runs from this one.
import { useState, type ReactNode } from "react";
import { Button, Sheet } from "@bstudio/ui";

export function StudyButton({ asked, children }: { readonly asked: boolean; readonly children: ReactNode }) {
  const [open, setOpen] = useState(asked);
  return (
    <>
      <Button variant="secondary" onPress={() => setOpen(true)}>Study</Button>
      <Sheet open={open} title="Study" onClose={() => setOpen(false)}>{open ? children : null}</Sheet>
    </>
  );
}
