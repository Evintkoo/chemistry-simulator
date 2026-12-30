import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { references } from "../testdata/organisms.ts";
import { ReferencePanel } from "./ReferencePanel.tsx";

afterEach(cleanup);

const button = (root: ParentNode, name: string) => [...root.querySelectorAll("button")].find((b) => b.textContent === name);

test("shows failed, not run and stale checks", () => {
  const { container } = renderThemed(<ReferencePanel entries={references} replay={null} onStartTutorial={() => {}} />);
  const statuses = [...container.querySelectorAll("tbody tr")].map((tr) => tr.children[2]!.textContent);
  expect(statuses).toEqual(["Failed", "Not run", "Not run for this worker"]);
});

test("cases of one gate and dataset stay apart", () => {
  const [first] = references;
  const a = { ...first!, inputSha256: "a".repeat(64) };
  const b = { ...first!, inputSha256: "b".repeat(64) };
  const panel = (entries: typeof references) => <ReferencePanel entries={entries} replay={null} onStartTutorial={() => {}} />;
  const view = renderThemed(panel([a, b]));
  view.rerender(panel([b]));
  const rows = [...view.container.querySelectorAll("tbody tr")];
  expect(rows).toHaveLength(1);
  expect(rows[0]!.textContent).toContain(b.inputSha256);
});

test("says the answer in words and folds the rows only when every check passes", () => {
  const passed = { ...references[0]!, current: true, status: "pass" as const };
  const panel = (entries: typeof references) => <ReferencePanel entries={entries} replay={null} onStartTutorial={() => {}} />;
  const view = renderThemed(panel([passed]));
  expect(view.container.textContent).toContain("All 1 checks pass for the engine that is running.");
  expect(view.container.querySelector("details")!.open).toBe(false);
  view.rerender(panel(references));
  expect(view.container.textContent).toContain("Of 3 checks: 0 passed, 1 failed, 2 not run.");
  expect(view.container.querySelector("details")!.open).toBe(true);
});
