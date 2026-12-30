// Against real servers and devstack 09's Postgres (DATABASE_URL).
import assert from "node:assert/strict";
import { connect } from "@bstudio/server-kit";

const SCRIPT = new URL("./healthcheck.ts", import.meta.url).pathname;

async function run(mode: string, env: Record<string, string>): Promise<number> {
  const { code } = await new Deno.Command(Deno.execPath(), { args: ["run", "-A", SCRIPT, mode], env }).output();
  return code;
}

async function withServer(status: number, check: (port: number, hosts: string[]) => Promise<void>) {
  const hosts: string[] = [];
  const server = Deno.serve({ hostname: "127.0.0.1", port: 0, onListen: () => {} }, (req) => {
    hosts.push(`${new URL(req.url).pathname} ${req.headers.get("host")}`);
    return new Response("{}", { status });
  });
  try {
    await check(server.addr.port, hosts);
  } finally {
    await server.shutdown();
  }
}

Deno.test("app: ready 200 is healthy and asks with the published port", async () => {
  await withServer(200, async (port, hosts) => {
    assert.deepEqual(await run("app", { BSTUDIO_LISTEN: `127.0.0.1:${port}`, BSTUDIO_PORT: "8089" }), 0);
    assert.deepEqual(hosts, ["/health/ready localhost:8089"]);
  });
});

Deno.test("app: 503 is unhealthy", async () => {
  await withServer(503, async (port) => {
    assert.deepEqual(await run("app", { BSTUDIO_LISTEN: `127.0.0.1:${port}` }), 1);
  });
});

Deno.test("app: a refused connection is unhealthy", async () => {
  const listener = Deno.listen({ hostname: "127.0.0.1", port: 0 });
  const port = (listener.addr as Deno.NetAddr).port;
  listener.close();
  assert.deepEqual(await run("app", { BSTUDIO_LISTEN: `127.0.0.1:${port}` }), 1);
});

Deno.test("engine: healthy only with a readable engines.json and the scheduler lock held", async () => {
  const url = Deno.env.get("DATABASE_URL")!;
  const dir = await Deno.makeTempDir();
  const env = { DATABASE_URL: url, BSTUDIO_DATA_DIR: dir };
  const holder = connect(url, { max: 1 });
  try {
    await holder`select pg_advisory_lock(42001, 1)`;
    assert.deepEqual(await run("engine", env), 1, "no engines.json");
    await Deno.writeTextFile(`${dir}/engines.json`, "{");
    assert.deepEqual(await run("engine", env), 1, "invalid engines.json");
    await Deno.writeTextFile(`${dir}/engines.json`, JSON.stringify({ engines: [], slots: 1, engineMemoryMib: 1 }));
    assert.deepEqual(await run("engine", env), 1, "no engine registered");
    const engine = { edition: "materials", path: "/x", digest: "sha256:0", engineVersion: "1", features: [] };
    await Deno.writeTextFile(`${dir}/engines.json`, JSON.stringify({ engines: [engine], slots: 1, engineMemoryMib: 1 }));
    assert.deepEqual(await run("engine", env), 0);
    await holder`select pg_advisory_unlock(42001, 1)`;
    assert.deepEqual(await run("engine", env), 1, "lock not held");
  } finally {
    await holder.end({ timeout: 2 });
    await Deno.remove(dir, { recursive: true });
  }
});
