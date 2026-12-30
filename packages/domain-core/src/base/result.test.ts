import { expect, test } from "vitest";
import { err, httpStatus, ok, type ErrorCode } from "./result.ts";

test("ok and err wrap their argument", () => {
  expect(ok(3)).toEqual({ ok: true, value: 3 });
  expect(err("no")).toEqual({ ok: false, error: "no" });
});

test("httpStatus in program C5 order", () => {
  const codes: ErrorCode[] = [
    "validation", "forbidden", "not_found", "conflict", "payload_too_large",
    "scientific_validation", "unsupported", "queue_full", "integrity", "unavailable",
  ];
  expect(codes.map(httpStatus)).toEqual([400, 403, 404, 409, 413, 422, 422, 429, 500, 503]);
});
