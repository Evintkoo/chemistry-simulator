import assert from "node:assert/strict";
import { type Log, makeLog } from "@bstudio/server-kit";

export type LogLine = Record<string, unknown>;

export function parseLines(lines: readonly string[]): LogLine[] {
  return lines.flatMap((line) => {
    try {
      return [JSON.parse(line) as LogLine];
    } catch {
      return [];
    }
  });
}

/** Fails unless one line has this event name and every listed field. Returns that line. */
export function assertEvent(lines: readonly string[], name: string, fields: LogLine = {}): LogLine {
  const found = parseLines(lines).find((line) =>
    line.event === name && Object.entries(fields).every(([key, value]) => line[key] === value)
  );
  assert.ok(found, `no ${name} event with ${JSON.stringify(fields)} in:\n${lines.join("\n")}`);
  return found;
}

export function assertNoSecrets(lines: readonly string[], markers: readonly string[]): void {
  assert.ok(lines.length > 0, "nothing was logged");
  for (const marker of markers) {
    for (const line of lines) assert.ok(!line.includes(marker), `log line holds ${marker}: ${line}`);
  }
}

export function captureLogs(service: "app" | "engine" = "app"): { lines: string[]; log: Log } {
  const lines: string[] = [];
  const log = makeLog({ service, version: "test", level: "debug", write: (line) => lines.push(line) });
  return { lines, log };
}
