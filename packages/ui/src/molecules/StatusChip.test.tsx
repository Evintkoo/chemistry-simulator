import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { StatusChip, statusWord } from "./StatusChip.tsx";

afterEach(cleanup);

test.each([
  ["queued", null, "Queued"],
  ["starting", null, "Starting"],
  ["running", null, "Running"],
  ["finalizing", null, "Storing"],
  ["failed", null, "Failed"],
  ["cancelled", null, "Stopped"],
  ["cancelled", "partial", "Partial"],
  ["succeeded", "accepted", "Accepted"],
  ["nonconverged", "nonconverged", "Not converged"],
] as const)("%s with verdict %s reads %s", (state, validity, word) => {
  const badges = renderThemed(<StatusChip state={state} validity={validity} />).container.querySelectorAll(".ui-badge");
  expect(badges).toHaveLength(1);
  expect(badges[0]!.textContent!.slice(1)).toBe(word);
  expect(statusWord(state, validity)).toBe(word);
});
