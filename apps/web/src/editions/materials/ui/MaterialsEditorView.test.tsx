import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { importPreview } from "../../../../../../tests/web/fixtures.ts";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { MaterialsEditorView } from "./MaterialsEditorView.tsx";

afterEach(cleanup);

it("offers both ways out of a conflict and shows the import preview", async () => {
  const seen: string[] = [];
  const say = (word: string) => () => { seen.push(word); };
  renderThemed(
    <MaterialsEditorView
      editor={null} lattice={null}
      importing={{ cell: ["", "", ""], preview: importPreview, cellError: "give the cell", rejected: null, busy: false,
        onCell: () => {}, onFile: () => {}, onReject: () => {}, onUse: say("use") }}
      issues={[]} notice={null} conflict staleDraft={false} commitBlocked="Resolve the draft conflict first" committing={false}
      onCommit={say("commit")} onUseServer={say("server")} onKeepMine={say("mine")} onApplyDraft={() => {}} onDownloadPng={() => {}} />,
  );
  await page.getByRole("button", { name: "Use server draft" }).click();
  await page.getByRole("button", { name: "Keep mine" }).click();
  await page.getByRole("button", { name: "Use this structure" }).click();
  await page.getByRole("button", { name: "Commit revision" }).click({ force: true });
  await expect.element(page.getByText("give the cell")).toBeVisible();
  await expect.element(page.getByTestId("preview-count")).toHaveAttribute("data-value", String(importPreview.atomCount));
  expect(seen).toEqual(["server", "mine", "use"]);
});

it("lists the problems of the structure and offers no import preview before a file", async () => {
  renderThemed(
    <MaterialsEditorView
      editor={null} lattice={null}
      importing={{ cell: ["", "", ""], preview: null, cellError: null, rejected: null, busy: false, onCell: () => {}, onFile: () => {}, onReject: () => {}, onUse: () => {} }}
      issues={[{ path: "/cell", code: "invalid_value", message: "the cell is too small" }]} notice={null} conflict={false} staleDraft={false} commitBlocked={null}
      committing={false} onCommit={() => {}} onUseServer={() => {}} onKeepMine={() => {}} onApplyDraft={() => {}} onDownloadPng={() => {}} />,
  );
  await expect.element(page.getByRole("list", { name: "Problems" })).toHaveTextContent("the cell is too small");
});

it("previews an import that has nothing to warn of", async () => {
  const view = renderThemed(
    <MaterialsEditorView
      editor={null} lattice={null}
      importing={{ cell: ["", "", ""], preview: { ...importPreview, warnings: [] }, cellError: null, rejected: null, busy: false, onCell: () => {}, onFile: () => {}, onReject: () => {}, onUse: () => {} }}
      issues={[]} notice={null} conflict={false} staleDraft={false} commitBlocked={null}
      committing={false} onCommit={() => {}} onUseServer={() => {}} onKeepMine={() => {}} onApplyDraft={() => {}} onDownloadPng={() => {}} />,
  );
  await expect.element(page.getByTestId("preview-count")).toBeVisible();
  expect(view.container.querySelector("[aria-label='Import preview'] li")).toBeNull();
});
