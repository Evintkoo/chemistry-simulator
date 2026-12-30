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
