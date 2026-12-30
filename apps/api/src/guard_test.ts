import assert from "node:assert/strict";
import { guard } from "./guard.ts";

const get = (host: string | null, port = 8080) => guard({ method: "GET", host, origin: null }, port);
const post = (host: string, origin: string | null, port = 8080) => guard({ method: "POST", host, origin }, port);

Deno.test("only the local host names with the configured port pass", () => {
  for (const host of ["localhost:8080", "LOCALHOST:8080", "127.0.0.1:8080", "[::1]:8080"]) {
    assert.equal(get(host), "ok", host);
  }
  for (
    const host of [
      null,
      "evil.example",
      "evil.example:8080",
      "localhost",
      "localhost:8081",
      "localhost.:8080",
      "localhost:8080.evil.example",
      "::1:8080",
      "[::1]",
      "[0:0:0:0:0:0:0:1]:8080",
      "127.1:8080",
      "0.0.0.0:8080",
      "localhost:8080, evil.example",
    ]
  ) {
    assert.equal(get(host), "host", String(host));
  }
});

Deno.test("a mutation needs the same origin", () => {
  assert.equal(post("localhost:8080", "http://localhost:8080"), "ok");
  for (
    const origin of [
      null,
      "null",
      "http://127.0.0.1:8080",
      "https://localhost:8080",
      "http://localhost",
      "http://localhost:8080/",
      "https://evil.example",
    ]
  ) {
    assert.equal(post("localhost:8080", origin), "origin", String(origin));
  }
  assert.equal(post("[::1]:8080", "http://[::1]:8080"), "ok");
});

Deno.test("port 80 also passes without a port; reads need no origin", () => {
  assert.equal(get("localhost", 80), "ok");
  assert.equal(get("localhost:8080"), "ok");
  assert.equal(guard({ method: "OPTIONS", host: "localhost:8080", origin: "https://evil.example" }, 8080), "ok");
});
