// The only proof of S14: the sessions of the release commit, scored. Run by
// `release_check.py check --require-signoff`; normal runs leave it out by its tag.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { ROOT } from "./compose.ts";

/** C: the candidate the evidence was collected for, else the checked-out commit. */
function candidate(): string {
  const evidence = join(ROOT, "release", "evidence", "09", "evidence.json");
  if (existsSync(evidence)) return (JSON.parse(readFileSync(evidence, "utf8")) as { candidate: string }).candidate;
  return execFileSync("git", ["-C", ROOT, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
}

test("T-M-S14 T-Q-S14 scored sessions pass", { tag: "@release" }, () => {
  const scored = spawnSync("python3", [
    join(ROOT, "tools", "release_usability.py"), "score",
    "--sessions", join(ROOT, "release", "usability", "sessions"), "--commit", candidate(),
  ], { encoding: "utf8" });
  expect(scored.status, scored.stderr).toBe(0);
});
