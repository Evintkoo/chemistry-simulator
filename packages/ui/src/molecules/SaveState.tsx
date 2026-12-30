import type { SaveStateProps } from "@bstudio/contracts";
import { Badge } from "../atoms/Badge.tsx";
import { Button } from "../atoms/Button.tsx";
import "./molecules.css";

const LOOK = {
  saved: { word: "Saved", tone: "success" },
  unsaved: { word: "Unsaved changes", tone: "neutral" },
  saving: { word: "Saving", tone: "info" },
  conflict: { word: "Changed elsewhere", tone: "warning" },
  failed: { word: "Not saved", tone: "danger" },
} as const;

export function SaveState(p: SaveStateProps) {
  return (
    <span className="ui-row">
      <span role="status">
        <Badge tone={LOOK[p.state].tone} text={LOOK[p.state].word} />
      </span>
      {p.state === "conflict" && p.onReload && (
        <Button variant="secondary" size="sm" onPress={p.onReload}>
          Reload
        </Button>
      )}
    </span>
  );
}
