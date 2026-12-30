import assert from "node:assert/strict";
import { serveStatic } from "./static.ts";
import { startApi } from "../../../tests/backend/helpers/api.ts";
import { raw } from "../../../tests/backend/helpers/client.ts";
import { makeWorld } from "../../../tests/backend/helpers/world.ts";

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; worker-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

Deno.test("static files, cache headers and no way out of the directory", async () => {
  const world = await makeWorld(import.meta.url, { migrate: false });
  const web = `${world.root}/web`;
  await Deno.mkdir(`${web}/assets`, { recursive: true });
  await Deno.writeTextFile(`${web}/index.html`, "<!doctype html>INDEX");
  await Deno.writeTextFile(`${web}/assets/app-abc123.js`, "export {};");
  await Deno.writeTextFile(`${world.root}/sentinel`, "SENTINEL");
  await Deno.symlink(`${world.root}/sentinel`, `${web}/link`);
  const server = startApi({ ...world, config: { ...world.config, webDir: web } }, []);
  try {
    for (const path of ["/", "/materials/projects/x"]) {
      const response = await server.request(path);
      assert.equal(response.status, 200);
      assert.equal(await response.text(), "<!doctype html>INDEX");
      assert.equal(response.headers.get("cache-control"), "no-cache");
      assert.equal(response.headers.get("content-security-policy"), CSP);
      assert.equal(response.headers.get("x-app-version"), "test");
    }
    const asset = await server.request("/assets/app-abc123.js");
    assert.equal(await asset.text(), "export {};");
    assert.equal(asset.headers.get("cache-control"), "public, max-age=31536000, immutable");
    assert.equal(asset.headers.get("content-security-policy"), CSP);

    const missing = await server.request("/api/v1/x");
    assert.equal(missing.status, 404);
    assert.equal(missing.headers.get("content-type"), "application/problem+json");
    assert.equal((await missing.json()).code, "not_found");

    const removed = await server.request("/materials", { method: "DELETE" });
    assert.equal(removed.status, 404);
    await removed.body?.cancel();

    for (const path of ["/..%2f..%2fsentinel", "/%2e%2e%2fsentinel", "/link", "/../sentinel"]) {
      const answer = await raw(server.port, `GET ${path} HTTP/1.1\r\nHost: localhost:${server.port}\r\nConnection: close\r\n\r\n`);
      assert.ok(!answer.body.includes("SENTINEL"), path);
    }
  } finally {
    await server.stop();
    await world.close();
  }
});

Deno.test("folders, unreadable paths, unknown endings and a build that is not there", async () => {
  const root = await Deno.makeTempDir();
  try {
    assert.equal(await serveStatic(`${root}/absent`, "/"), null);
    await Deno.mkdir(`${root}/assets`);
    assert.equal(await serveStatic(root, "/"), null);
    await Deno.writeTextFile(`${root}/index.html`, "INDEX");
    await Deno.writeTextFile(`${root}/data.xyz`, "XYZ");
    for (const path of ["/assets", "/%zz", "/a%00b", "/"]) {
      assert.equal(await (await serveStatic(root, path))!.text(), "INDEX", path);
    }
    const unknown = (await serveStatic(root, "/data.xyz"))!;
    assert.equal(unknown.headers.get("content-type"), "application/octet-stream");
    await unknown.body?.cancel();
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});
