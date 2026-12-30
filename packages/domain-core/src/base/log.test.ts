import { expect, test } from "vitest";
import { LOG_FIELDS, logLine } from "./log.ts";

const base = { ts: "2026-12-30T00:00:00Z", service: "app", version: "1", trace_id: "t1" } as const;

test("logLine_keeps_base_level_event_and_allowed_fields", () => {
  const line = logLine("info", "http_request", { method: "GET", status: 200, filename: "h2.xyz", path: "/Users/a", token: "s" }, base);
  expect(line).not.toContain("\n");
  expect(JSON.parse(line)).toEqual({
    ts: "2026-12-30T00:00:00Z", level: "info", event: "http_request", service: "app", version: "1", trace_id: "t1",
    method: "GET", status: 200,
  });
});

test("LOG_FIELDS is the planned list", () => {
  expect(LOG_FIELDS.join(", ")).toBe(
    "job_id, attempt_id, method, route, status, duration_ms, reason, edition, action, limit, from, to, outcome, code, " +
    "wall_ms, rss_peak_mib, slots, budget_mib, interrupted_count, kind, expected, actual, replayed, step, fingerprint, " +
    "engine_version, digest, state, bytes, project_id, count, line",
  );
});

test("the migration number is not lost behind the app version", () => {
  const line = logLine("info", "migration_applied", { version: "7", duration_ms: 3 }, base);
  expect(JSON.parse(line)).toMatchObject({ version: "1", migration_version: "7", duration_ms: 3 });
  expect(JSON.parse(logLine("info", "http_request", { version: "7" }, base))).not.toHaveProperty("migration_version");
});
