import assert from "node:assert/strict";
import { startApi } from "../../../tests/backend/helpers/api.ts";
import { raw } from "../../../tests/backend/helpers/client.ts";
import { assertEvent } from "../../../tests/backend/helpers/logs.ts";
import { makeWorld } from "../../../tests/backend/helpers/world.ts";
import { type Mount, uuidParam } from "./app.ts";
import { jsonBody } from "./body.ts";
import { health } from "./routes/health.ts";
import { preferences } from "./routes/preferences.ts";

const probe: Mount = (app) => {
  app.post("/api/v1/echo", async (c) => c.json({ ok: (await jsonBody(c, "put-draft")) !== null }));
  app.get("/api/v1/boom", () => {
    throw new Error("secret marker /var/data");
  });
};

const nested = (depth: number) => {
  // `depth` levels of objects in all, the outer one included
  let inner = "1";
  for (let i = 1; i < depth; i++) inner = `{"a":${inner}}`;
  return `{"structure":${inner},"recipe":null}`;
};

const sized = (bytes: number) => {
  const empty = '{"structure":{"a":""},"recipe":null}';
  return empty.replace('""', `"${"x".repeat(bytes - empty.length)}"`);
};

Deno.test("guard before every route, limits, and unknown errors", async () => {
  const world = await makeWorld(import.meta.url);
  const webDir = `${world.root}/web`;
  await Deno.mkdir(`${webDir}/assets`, { recursive: true });
  await Deno.writeTextFile(`${webDir}/index.html`, "INDEX");
  await Deno.writeTextFile(`${webDir}/assets/a.js`, "ASSET");
  const api = startApi({ ...world, config: { ...world.config, webDir } }, [probe, health, preferences]);
  const local = `Host: localhost:${api.port}\r\n`;
  const send = (head: string) => raw(api.port, `${head}Connection: close\r\n\r\n`);
  try {
    assert.equal((await send("GET /health/ready HTTP/1.1\r\n")).status, 403);
    for (const path of ["/", "/assets/a.js", "/health/ready", "/api/v1/preferences"]) {
      const refused = await send(`GET ${path} HTTP/1.1\r\nHost: evil.example\r\n`);
      assert.equal(refused.status, 403, path);
      assert.ok(!/access-control/i.test(refused.headers), path);
      assert.equal((await send(`GET ${path} HTTP/1.1\r\n${local}`)).status, 200, path);
    }
    assertEvent(world.lines, "request_refused", { reason: "host" });

    // F5: a foreign Origin changes nothing.
    const foreign = await api.request("/api/v1/preferences", {
      method: "PATCH",
      headers: { origin: "https://evil.example" },
      ifMatch: 1,
      json: { theme: "dark" },
    });
    assert.equal(foreign.status, 403);
    assert.equal((await foreign.json()).code, "forbidden");
    assertEvent(world.lines, "request_refused", { reason: "origin" });
    const [row] = await world.sql<{ row_version: number }[]>`select row_version from app.preferences`;
    assert.equal(row.row_version, 1);

    const post = (body: string) => api.request("/api/v1/echo", { method: "POST", body });
    const limit = 8 * 1024 * 1024;
    for (const [body, status] of [[sized(limit), 200], [sized(limit + 1), 413], [nested(31), 200], [nested(32), 200], [nested(33), 400]] as const) {
      const response = await post(body);
      assert.equal(response.status, status, `${body.length}`);
      await response.body?.cancel();
    }

    const boom = await api.request("/api/v1/boom");
    assert.equal(boom.status, 503);
    assert.equal(boom.headers.get("cache-control"), "no-store");
    assert.equal(boom.headers.get("x-app-version"), "test");
    const text = await boom.text();
    assert.ok(!text.includes("secret"));
    assert.ok(world.lines.every((line) => !line.includes("secret marker")));
    assertEvent(world.lines, "internal_error");
    assertEvent(world.lines, "http_request", { route: "/api/v1/boom", status: 503, method: "GET" });
  } finally {
    await api.stop();
    await world.close();
  }
});

Deno.test("a value the database cannot take is the caller's mistake; a path that is no id names nothing", async () => {
  const world = await makeWorld(import.meta.url, { migrate: false });
  const probe: Mount = (app, { sql }) => {
    app.get("/api/v1/cast/:id", async (c) => c.json(await sql`select ${uuidParam(c, "id")}::uuid`));
    app.get("/api/v1/date", async (c) => c.json(await sql`select ${"2000-99-99"}::text::timestamptz`));
  };
  const api = startApi(world, [probe]);
  try {
    const bad = await api.request("/api/v1/date");
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).code, "validation");
    const none = await api.request("/api/v1/cast/nothing");
    assert.equal(none.status, 404);
    await none.body?.cancel();
    // Without a web build a page is not found, and nothing but GET and HEAD is ever answered with one.
    for (const method of ["GET", "HEAD", "DELETE"]) {
      const page = await api.request("/materials", { method });
      assert.equal(page.status, 404, method);
      await page.body?.cancel();
    }
  } finally {
    await api.stop();
    await world.close();
  }
});
