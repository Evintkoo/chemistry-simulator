import { describe, expect, it } from "vitest";
import { setupActions } from "./setupActions.ts";

describe("setupActions, the table of section 3.3", () => {
  it.each([
    ["succeeded", false, "again", null], ["succeeded", true, "changes", null],
    ["cancelled", false, "again", null], ["failed", true, "changes", null],
    ["running", false, null, null], ["running", true, "stop", "after"],
    ["starting", true, "stop", "after"], ["queued", true, "update", "keep"], ["queued", false, null, null],
    ["cancelling", true, "changes", null], ["finalizing", false, null, null], ["finalizing", true, "changes", null],
  ] as const)("%s, changed %s", (state, changed, primary, secondary) => {
    expect(setupActions(state, changed)).toEqual({ primary, secondary });
  });
});
