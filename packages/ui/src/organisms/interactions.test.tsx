import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { ComparePanel } from "./ComparePanel.tsx";
import { ExportDialog } from "./ExportDialog.tsx";
import { ScientificStudyPanel } from "./ScientificStudyPanel.tsx";

afterEach(cleanup);

test("ticking a run of a comparison names it", async () => {
  const toggled: string[] = [];
  const { container } = renderThemed(
    <ComparePanel candidates={[{ id: "a", label: "Run a", validity: "partial", selected: false }]} incompatible={[]}
      onToggle={(id) => toggled.push(id)} onCompare={() => {}} />,
  );
  await userEvent.click(container.querySelector("input")!);
  expect(toggled).toEqual(["a"]);
});

test("an export is ticked, started and closed with Escape", async () => {
  const calls: string[] = [];
  const { container } = renderThemed(
    <ExportDialog open attempts={[{ id: "a", label: "Run a", selected: true }]} status="succeeded" sha256={null} href={null}
      onToggle={(id) => calls.push(id)} onStart={() => calls.push("start")} onClose={() => calls.push("close")} />,
  );
  await userEvent.click(container.querySelector("input")!);
  await userEvent.click([...container.querySelectorAll("button")].find((b) => b.textContent === "Start export")!);
  await userEvent.keyboard("{Escape}");
  expect(calls).toEqual(["a", "start", "close"]);
  expect(container.querySelector("a")).toBeNull();
});

test("a study's state filter reports the chosen state", async () => {
  const chosen: string[] = [];
  const { container } = renderThemed(
    <ScientificStudyPanel title="Study" excluded={0} filter="all" canRetry={false} points={[]} onFilter={(f) => chosen.push(f)} onRetry={() => {}} />,
  );
  await userEvent.selectOptions(container.querySelector("select")!, "failed");
  expect(chosen).toEqual(["failed"]);
});
