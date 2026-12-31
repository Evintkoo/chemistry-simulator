// The run page's ⋯ menu: what can be done with the simulation this run belongs to.
import { useState } from "react";
import type { Edition } from "@bstudio/contracts";
import { Button, Menu, Sheet, type MenuItem } from "@bstudio/ui";
import { ActionError } from "../../../app/ActionError.tsx";
import { useApi } from "../../../app/providers.tsx";
import { useAction } from "../../../app/useAction.ts";

export function SimulationMenu({ edition, projectId, name, runs = [], onNavigate }: {
  readonly edition: Edition; readonly projectId: string; readonly name: string; onNavigate(to: string): void;
  /** The runs of the simulation, listed first; empty when there is only one. */
  readonly runs?: readonly MenuItem[];
}) {
  const api = useApi();
  const action = useAction();
  const [asked, setAsked] = useState<"rename" | "delete" | null>(null);
  const [typed, setTyped] = useState("");
  const close = () => setAsked(null);
  const rename = () => void action.run(async () => {
    const project = await api.getProject(projectId);
    return project.ok ? api.updateProject(projectId, { name: typed.trim() }, { ifMatch: project.value.rowVersion }) : project;
  }, close);

  return (
    <>
      <Menu label={`Actions for ${name}`} items={[
        ...runs,
        { id: "rename", label: "Rename", onSelect: () => { setTyped(name); setAsked("rename"); } },
        { id: "duplicate", label: "Duplicate", onSelect: () => void action.run(
          () => api.createProject({ name: `${name} copy`, edition, duplicateOf: projectId }),
          (copy) => onNavigate(`/${edition}/projects/${copy.id}`)) },
        { id: "history", label: "History", href: `/${edition}/projects/${projectId}?view=history` },
        { id: "delete", label: "Delete", danger: true, onSelect: () => setAsked("delete") },
      ]} />
      <ActionError error={action.error} onReload={action.reload} />
      <Sheet open={asked === "rename"} title="Rename" onClose={close}>
        <form className="ui-stack" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) rename(); }}>
          <label className="ui-stack">Name<input className="ui-input" value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
          <Button variant="primary" type="submit" busy={action.busy} disabled={!typed.trim()} onPress={() => {}}>Save name</Button>
        </form>
      </Sheet>
      <Sheet open={asked === "delete"} title={`Delete ${name}?`} onClose={close}>
        <p>The simulation and its runs move to Deleted, where they can be restored for 30 days.</p>
        <Button variant="danger" busy={action.busy}
          onPress={() => void action.run(() => api.deleteProject(projectId), () => onNavigate("/simulations"), { leaving: true })}>Delete</Button>
      </Sheet>
    </>
  );
}
