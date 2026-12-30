// Writes the file named by QUANTUM_GATES from this run's results only.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { Reporter, TestCase, TestResult } from "@playwright/test/reporter";
import { gateRows, type Result } from "./gateRows.ts";

const repo = fileURLToPath(new URL("../../../../", import.meta.url));

export default class GateReporter implements Reporter {
  private readonly results = new Map<string, Result>();

  onTestEnd(test: TestCase, result: TestResult): void {
    const observed = result.attachments.filter((a) => a.name === "observed" && a.body)
      .map((a) => JSON.parse(a.body!.toString("utf8")) as Record<string, unknown>);
    // A retried test is judged by its last attempt.
    this.results.set(test.id, { title: test.title, status: result.status, observed: Object.assign({}, ...observed) });
  }

  onEnd(): void {
    const arch = process.arch === "arm64" ? "arm64" : "amd64";
    const commit = execFileSync("git", ["-C", repo, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const digest = `sha256:${createHash("sha256").update(readFileSync(`${repo}dist/bin/linux-${arch}/bqchem`)).digest("hex")}`;
    const file = process.env.QUANTUM_GATES!;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(gateRows([...this.results.values()], { commit, digest, arch }), null, 2)}\n`);
  }
}
