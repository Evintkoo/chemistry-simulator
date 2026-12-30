import { describe, expect, it } from "vitest";
import { createClientLog, logLevel } from "./clientLog.ts";

describe("client log", () => {
  it("records debug in development only", () => {
    expect(logLevel(true)).toBe("debug");
    expect(logLevel(false)).toBe("info");
    const log = createClientLog({ level: "info", now: () => 1 });
    log.debug("client_resync", { code: "gap" });
    log.info("client_webgl_lost", { code: "lost" });
    expect(log.entries()).toEqual([{ ts: 1, level: "info", event: "client_webgl_lost", code: "lost" }]);
  });

  it("keeps only the allowed fields and prints each entry", () => {
    const printed: object[] = [];
    const log = createClientLog({ level: "debug", now: () => 2, print: (e) => printed.push(e) });
    log.debug("x", { status: 500, name: "secret", filename: "a.xyz" } as never);
    expect(log.entries()).toEqual([{ ts: 2, level: "debug", event: "x", status: 500 }]);
    expect(printed).toEqual(log.entries());
  });

  it("is a ring of 200 entries and at most 64 KiB", () => {
    let n = 0;
    const log = createClientLog({ level: "info", now: () => n++ });
    for (let i = 0; i < 250; i += 1) log.info("e");
    expect(log.entries()).toHaveLength(200);
    expect(log.entries()[0]?.ts).toBe(50);
    for (let i = 0; i < 100; i += 1) log.info("e", { route: "r".repeat(2000) });
    expect(new TextEncoder().encode(JSON.stringify(log.entries())).length).toBeLessThanOrEqual(65536);
  });
});
