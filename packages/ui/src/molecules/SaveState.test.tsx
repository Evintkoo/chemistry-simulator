import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { SaveState } from "./SaveState.tsx";

afterEach(cleanup);

test.each([
  ["saved", "Saved"],
  ["unsaved", "Unsaved changes"],
  ["saving", "Saving"],
  ["failed", "Not saved"],
] as const)("%s", (state, word) => {
  expect(renderThemed(<SaveState state={state} />).container.textContent).toContain(word);
});

test("a conflict offers reload", async () => {
  let reloads = 0;
  const { container } = renderThemed(<SaveState state="conflict" onReload={() => (reloads += 1)} />);
  expect(container.textContent).toContain("Changed elsewhere");
  await userEvent.click(container.querySelector("button")!);
  expect(reloads).toBe(1);
});
