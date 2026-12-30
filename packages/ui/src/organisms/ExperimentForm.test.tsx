import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { ExperimentForm } from "./ExperimentForm.tsx";

afterEach(cleanup);

const button = (root: ParentNode, name: string) => [...root.querySelectorAll("button")].find((b) => b.textContent === name);

const base = {
  sections: [{ id: "a", title: "Sampling", advanced: true, content: <input id="/sampling/dt" aria-label="Time step" /> }],
  issues: [],
  estimate: { loading: false, estimate: null, warnings: [] },
  submitting: false,
  blockedReason: null,
};

test("submits when nothing blocks it", async () => {
  let submits = 0;
  const { container } = renderThemed(<ExperimentForm {...base} onSubmit={() => (submits += 1)} />);
  await userEvent.click(button(container, "Run live")!);
  expect(submits).toBe(1);
});

test.each([
  [{ issues: [{ path: "/sampling/dt", code: "c", message: "Too large" }] }, "Fix the listed problems first"],
  [{ blockedReason: "Server not reachable" }, "Server not reachable"],
  [{ submitting: true }, ""],
])("blocked by %o", (change, reason) => {
  let submits = 0;
  const { container } = renderThemed(<ExperimentForm {...base} {...change} onSubmit={() => (submits += 1)} />);
  const run = button(container, "Run live")!;
  expect(run.getAttribute("aria-disabled")).toBe("true");
  run.click();
  expect(submits).toBe(0);
  expect(container.textContent).toContain(reason);
});

test("an issue focuses its field", async () => {
  const issues = [{ path: "/sampling/dt", code: "c", message: "Too large" }];
  const { container } = renderThemed(<ExperimentForm {...base} issues={issues} onSubmit={() => {}} />);
  await userEvent.click(button(container, "Too large")!);
  expect(document.activeElement!.id).toBe("/sampling/dt");
});

test("submitting the form itself does not reload the page", () => {
  const { container } = renderThemed(<ExperimentForm {...base} onSubmit={() => {}} />);
  const submit = new Event("submit", { bubbles: true, cancelable: true });
  container.querySelector("form")!.dispatchEvent(submit);
  expect(submit.defaultPrevented).toBe(true);
});
