/// <reference lib="deno.ns" />
import assert from "node:assert/strict";
import { loadConfig } from "./config.ts";

const URL_ = "postgres://u@127.0.0.1:5432/d";

Deno.test("defaults and accepted values", () => {
  const got = loadConfig({ DATABASE_URL: URL_ });
  assert.ok(got.ok);
  assert.deepEqual(got.value, {
    databaseUrl: URL_,
    port: 8080,
    listen: { hostname: "0.0.0.0", port: 8080 },
    dataDir: "/data",
    workDir: "/work",
    workersFile: null,
    slots: 1,
    webDir: null,
    referencesFile: null,
    appVersion: "dev",
    logLevel: "info",
  });
  const two = loadConfig({ DATABASE_URL: URL_, BSTUDIO_SLOTS: "2", BSTUDIO_LISTEN: "[::1]:90", BSTUDIO_PORT: "80" });
  assert.ok(two.ok);
  assert.equal(two.value.slots, 2);
  assert.equal(two.value.port, 80);
  assert.deepEqual(two.value.listen, { hostname: "::1", port: 90 });
});

Deno.test("bad values are refused by name", () => {
  for (
    const [env, name] of [
      [{}, "DATABASE_URL"],
      [{ DATABASE_URL: URL_, BSTUDIO_SLOTS: "0" }, "BSTUDIO_SLOTS"],
      [{ DATABASE_URL: URL_, BSTUDIO_SLOTS: "3" }, "BSTUDIO_SLOTS"],
      [{ DATABASE_URL: URL_, BSTUDIO_PORT: "65536" }, "BSTUDIO_PORT"],
      [{ DATABASE_URL: URL_, BSTUDIO_PORT: "80a" }, "BSTUDIO_PORT"],
      [{ DATABASE_URL: URL_, BSTUDIO_LISTEN: "8080" }, "BSTUDIO_LISTEN"],
      [{ DATABASE_URL: URL_, LOG_LEVEL: "trace" }, "LOG_LEVEL"],
    ] as const
  ) {
    const got = loadConfig(env);
    assert.ok(!got.ok, name);
    assert.equal(got.error.message, `invalid configuration: ${name}`);
  }
});
