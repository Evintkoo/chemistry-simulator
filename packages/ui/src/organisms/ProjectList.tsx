import type { ProjectListProps, ProjectSummary } from "@bstudio/contracts";
import { useState } from "react";
import { Badge } from "../atoms/Badge.tsx";
import { Button } from "../atoms/Button.tsx";
import { ConfirmAction } from "../molecules/ConfirmAction.tsx";
import { EmptyState } from "../molecules/EmptyState.tsx";
import "./organisms.css";

const date = (iso: string): string => new Date(iso).toLocaleDateString();

function Row({ item, list }: { readonly item: ProjectSummary; readonly list: ProjectListProps }) {
  const [name, setName] = useState<string | null>(null);
  const edition = <Badge tone="neutral" text={item.edition === "materials" ? "Materials" : "Quantum"} />;

  if (item.deletedAt !== null) {
    return (
      <li className="ui-card ui-project">
        <strong>{item.name}</strong>
        {edition}
        {item.purgeAt !== null && (
          <span className="ui-muted">
            Removed for good on <time dateTime={item.purgeAt}>{date(item.purgeAt)}</time>
          </span>
        )}
        <Button variant="secondary" onPress={() => list.onRestore(item.id)}>
          Restore
        </Button>
      </li>
    );
  }

  const archived = item.archivedAt !== null;
  return (
    <li className="ui-card ui-project">
      {name === null ? (
        <>
          <div className="ui-row">
            <Button variant="ghost" onPress={() => list.onOpen(item.id)}>
              {item.name}
            </Button>
            {edition}
            {archived && <Badge tone="neutral" text="Archived" />}
          </div>
          <span className="ui-muted">
            Created <time dateTime={item.createdAt}>{date(item.createdAt)}</time>
          </span>
          <div className="ui-row ui-project-actions">
          <Button variant="secondary" size="sm" onPress={() => setName(item.name)}>
            Rename
          </Button>
          <Button variant="secondary" size="sm" onPress={() => list.onDuplicate(item.id)}>
            Duplicate
          </Button>
          <Button variant="secondary" size="sm" onPress={() => list.onArchive(item.id, !archived)}>
            {archived ? "Unarchive" : "Archive"}
          </Button>
          <ConfirmAction
            label="Delete"
            title={`Delete ${item.name}?`}
            body={`${item.name} can be restored for ${list.retentionDays} days. After that it is removed for good.`}
            onConfirm={() => list.onDelete(item.id)}
          />
          </div>
        </>
      ) : (
        <form
          className="ui-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim() !== "") {
              list.onRename(item.id, name.trim());
              setName(null);
            }
          }}
        >
          <input className="ui-input" aria-label="Project name" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="ui-btn" data-variant="primary">
            Save
          </button>
          <Button variant="secondary" onPress={() => setName(null)}>
            Cancel
          </Button>
        </form>
      )}
    </li>
  );
}

export function ProjectList(p: ProjectListProps) {
  if (p.items.length === 0) return <EmptyState title="No projects" body="Create a project or start from a template." />;
  return (
    <ul className="ui-projects" aria-label="Projects">
      {p.items.map((item) => (
        <Row key={item.id} item={item} list={p} />
      ))}
    </ul>
  );
}
