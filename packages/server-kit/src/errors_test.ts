/// <reference lib="deno.ns" />
import assert from "node:assert/strict";
import { must, problem, Refusal, refuse } from "./errors.ts";

Deno.test("each error code has its HTTP status and a problem body", async () => {
  const table = [
    ["validation", 400],
    ["forbidden", 403],
    ["not_found", 404],
    ["conflict", 409],
    ["payload_too_large", 413],
    ["scientific_validation", 422],
    ["unsupported", 422],
    ["queue_full", 429],
    ["integrity", 500],
    ["unavailable", 503],
  ] as const;
  for (const [code, status] of table) {
    const response = problem({ code, message: "m" }, "t-1");
    assert.equal(response.status, status, code);
    assert.equal(response.headers.get("content-type"), "application/problem+json");
    const body = await response.json();
    assert.deepEqual(Object.keys(body).sort(), ["code", "detail", "issues", "recoverable", "status", "title", "traceId", "type"]);
    assert.equal(body.code, code);
    assert.equal(body.traceId, "t-1");
    assert.equal(body.recoverable, code !== "integrity");
  }
  assert.throws(() => refuse("conflict", "m"), (e: Refusal) => e.error.code === "conflict" && !("issues" in e.error));
});

Deno.test("refuse throws the domain error, with issues only when given", () => {
  const issues = [{ path: "/a", code: "c", message: "m" }];
  assert.throws(() => refuse("conflict", "no"), (e: Refusal) => e.message === "no" && !("issues" in e.error));
  assert.throws(() => refuse("conflict", "no", issues), (e: Refusal) => e.error.issues === issues);
});

Deno.test("must gives the value of a result or throws its error as a refusal", () => {
  assert.equal(must({ ok: true, value: 7 }), 7);
  const error = { code: "validation", message: "no" } as const;
  assert.throws(() => must({ ok: false, error }), (e: Refusal) => e.error === error);
});
