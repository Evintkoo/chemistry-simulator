import type { ReactNode } from "react";
import type { ImportPreview, Issue } from "@bstudio/contracts";
import { Button, EditorTemplate, ErrorText, FileDropzone, FormField, NumericInput } from "@bstudio/ui";

export type ImportPanelProps = {
  readonly cell: readonly [string, string, string];
  readonly preview: ImportPreview | null;
  readonly cellError: string | null;
  readonly rejected: string | null;
  readonly busy: boolean;
  onCell(cell: [string, string, string]): void;
  onFile(file: File): void;
  onReject(reason: "too_large" | "wrong_type" | "multiple"): void;
  onUse(): void;
};

export type MaterialsEditorViewProps = {
  readonly editor: ReactNode;
  readonly lattice: ReactNode;
  readonly importing: ImportPanelProps;
  /** Problems of the last refused commit. */
  readonly issues: readonly Issue[];
  readonly notice: ReactNode;
  readonly conflict: boolean;
  /** A draft made from an older revision, waiting for the user's decision. */
  readonly staleDraft: boolean;
  readonly commitBlocked: string | null;
  readonly committing: boolean;
  onCommit(): void;
  onUseServer(): void;
  onKeepMine(): void;
  onApplyDraft(): void;
  onDownloadPng(): void;
};

export const MAX_UPLOAD_BYTES = 67108864;
const AXES = ["x", "y", "z"] as const;

export function MaterialsEditorView(p: MaterialsEditorViewProps) {
  const i = p.importing;
  return (
    <EditorTemplate
      heading="Structure"
      toolbar={(
        <div className="ui-row">
          <Button variant="primary" busy={p.committing} disabled={p.commitBlocked !== null}
            {...(p.commitBlocked === null ? {} : { disabledReason: p.commitBlocked })} onPress={p.onCommit}>
            Commit revision
          </Button>
          <Button variant="secondary" onPress={p.onDownloadPng}>Download PNG</Button>
        </div>
      )}
      viewport={(
        <div className="ui-stack">
          {p.notice}
          {p.conflict ? (
            <div className="ui-card ui-notice ui-row" role="alert">
              <span>The draft was changed elsewhere.</span>
              <Button variant="secondary" onPress={p.onUseServer}>Use server draft</Button>
              <Button variant="secondary" onPress={p.onKeepMine}>Keep mine</Button>
            </div>
          ) : null}
          {p.staleDraft ? (
            <div className="ui-card ui-notice ui-row" role="status">
              <span>There is a draft made from an older revision.</span>
              <Button variant="secondary" onPress={p.onApplyDraft}>Apply the older draft</Button>
            </div>
          ) : null}
          {p.issues.length > 0 ? (
            <ul className="ui-num-list" aria-label="Problems">
              {p.issues.map((issue) => <li key={`${issue.path} ${issue.code}`}>{issue.message}</li>)}
            </ul>
          ) : null}
          {p.editor}
        </div>
      )}
      table={(
        <div className="ui-stack">
          {p.lattice}
          <section className="ui-stack" aria-label="Import">
            <h2>Import a file</h2>
            <fieldset className="ui-row">
              <legend>Cell for a plain XYZ file (sigma)</legend>
              {AXES.map((axis, a) => (
                <FormField key={axis} id={`import-cell-${axis}`} label={`Import cell ${axis}`}>
                  {(field) => (
                    <NumericInput {...field} rawValue={i.cell[a]!}
                      onChange={(raw) => i.onCell(i.cell.map((c, k) => (k === a ? raw : c)) as [string, string, string])} />
                  )}
                </FormField>
              ))}
            </fieldset>
            {i.cellError ? <ErrorText id="import-cell-error">{i.cellError}</ErrorText> : null}
            <FileDropzone accept={[".xyz", ".extxyz"]} maxBytes={MAX_UPLOAD_BYTES} disabled={i.busy} onFile={i.onFile} onReject={i.onReject} />
            {i.rejected ? <ErrorText id="import-rejected">{i.rejected}</ErrorText> : null}
            {i.preview ? (
              <div className="ui-card ui-stack" role="group" aria-label="Import preview">
                <span data-testid="preview-count" data-value={i.preview.atomCount}>{i.preview.atomCount} atoms</span>
                {i.preview.warnings.length > 0 ? (
                  <ul className="ui-num-list">
                    {i.preview.warnings.map((w) => <li key={`${w.path} ${w.message}`}>{w.message}</li>)}
                  </ul>
                ) : null}
                <Button variant="primary" busy={i.busy} onPress={i.onUse}>Use this structure</Button>
              </div>
            ) : null}
          </section>
        </div>
      )}
    />
  );
}
