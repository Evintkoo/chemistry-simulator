/// <reference lib="deno.ns" />
import assert from "node:assert/strict";
import { assertEvent } from "../../../tests/backend/helpers/logs.ts";
import { makeWorld, type Spawned } from "../../../tests/backend/helpers/world.ts";

function freePort(): number {
  const listener = Deno.listen({ hostname: "127.0.0.1", port: 0 });
  const { port } = listener.addr as Deno.NetAddr;
  listener.close();
  return port;
}

async function answers(port: number, api: Spawned): Promise<number> {
  let exited = false;
  api.status.then(() => exited = true);
  while (!exited) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/v1/preferences`);
      await response.body?.cancel();
      return response.status;
    } catch {
      await new Promise((r) => setTimeout(r, 50));
    }
  }
  throw new Error("the api process ended before answering");
}

Deno.test("the app migrates, serves and stops on SIGTERM", async () => {
  const world = await makeWorld(import.meta.url, { migrate: false });
  try {
    const port = freePort();
    const api = world.runApi(port);
    assert.equal(await answers(port, api), 200);
    assert.equal((await api.stop()).code, 0);
    assertEvent(api.lines, "migration_applied");
  } finally {
    await world.close();
  }
});

Deno.test("a bad setting or a bad references file ends the process", async () => {
  const world = await makeWorld(import.meta.url, { migrate: false });
  try {
    const unset = world.runApi(freePort(), { BSTUDIO_SLOTS: "9" });
    assert.equal((await unset.status).code, 1);
    const file = `${world.root}/references.json`;
    await Deno.writeTextFile(file, "{}");
    const refused = world.runApi(freePort(), { BSTUDIO_REFERENCES_FILE: file });
    assert.equal((await refused.status).code, 1);
    assertEvent(refused.lines, "internal_error");
  } finally {
    await world.close();
  }
});
