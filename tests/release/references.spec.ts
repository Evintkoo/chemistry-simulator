import { expect, test } from "@playwright/test";
import { api, unwrap } from "../integration/helpers/api.ts";
import { shipped } from "./compose.ts";

test("T-FR-909 every shipped reference row passed on the running binaries", async () => {
  const capabilities = await unwrap(api().capabilities());
  const sums = await shipped(["exec", "-T", "engine", "sha256sum", "/opt/workers/bmat", "/opt/workers/bqchem"]);
  const running = new Map(sums.trim().split("\n").map((line) => {
    const [sha, path] = line.split(/\s+/);
    return [path.endsWith("bmat") ? "materials" : "quantum", `sha256:${sha}`];
  }));
  for (const [edition, prefix] of [["materials", "M-"], ["quantum", "Q-"]] as const) {
    const digest = capabilities.editions.find((e) => e.edition === edition)?.workerDigest;
    expect(digest).toBe(running.get(edition));
    const rows = capabilities.references.filter((r) => r.gate.startsWith(prefix));
    expect(rows.length, edition).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.status, `${row.gate} ${row.datasetVersion}`).toBe("pass");
      expect(row.engineDigest).toBe(digest);
    }
  }
});
