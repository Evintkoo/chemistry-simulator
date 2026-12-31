import type { StructureEditorProps } from "@bstudio/contracts";
import { Button, SaveState } from "@bstudio/ui";
import { type KeyboardEvent, useMemo } from "react";
import { SimulationStage } from "../stage/SimulationStage.tsx";
import type { StageData } from "../stage/types.ts";
import { GeometryTable } from "./GeometryTable.tsx";

export function StructureEditor(p: StructureEditorProps) {
  const data = useMemo<StageData>(
    () => ({ kind: "structure", atoms: p.scene.atoms, cell: p.scene.cell, unit: p.scene.unit }),
    [p.scene],
  );
  const keyDown = (e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === "s") {
      e.preventDefault();
      p.onSave();
      return;
    }
    const redo = (key === "z" && e.shiftKey) || (key === "y" && e.ctrlKey);
    const undo = key === "z" && !e.shiftKey;
    // In a text field the browser's own undo wins.
    const target = e.target as HTMLElement;
    if (!(undo || redo) || target.matches("input, textarea") || target.isContentEditable) return;
    e.preventDefault();
    if (undo && p.canUndo) p.onUndo();
    if (redo && p.canRedo) p.onRedo();
  };

  return (
    <div onKeyDown={keyDown}>
      <div role="toolbar" aria-label="Structure editing" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <Button variant="secondary" disabled={!p.canUndo} onPress={p.onUndo}>Undo</Button>
        <Button variant="secondary" disabled={!p.canRedo} onPress={p.onRedo}>Redo</Button>
        <Button variant="primary" onPress={p.onSave}>Save</Button>
        <SaveState state={p.saveState} onReload={p.onReload} />
      </div>
      <div className="ui-split-box">
        <div className="ui-split">
          <div>
            <SimulationStage
              label={p.label}
              data={data}
              height="clamp(320px, 65vh, 720px)"
              selectedIds={p.selectedIds}
              onSelect={p.onSelect}
              pickOne
              still
              {...(p.onRendered === undefined ? {} : { onRendered: p.onRendered })}
              {...(p.captureRef === undefined ? {} : { captureRef: p.captureRef })}
            />
          </div>
          <div>
            <GeometryTable
              rows={p.rows}
              unit={p.unit}
              readOnly={p.readOnly}
              errors={p.errors}
              selectedIds={p.selectedIds}
              onSelect={p.onSelect}
              onEdit={p.onEdit}
            />
            {p.inspector}
          </div>
        </div>
      </div>
    </div>
  );
}
