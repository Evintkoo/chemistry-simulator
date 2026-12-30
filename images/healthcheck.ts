/// <reference lib="deno.ns" />
// The container healthchecks: `healthcheck.ts app` or `healthcheck.ts engine`; exit 0 means healthy.
import { connect, type EnginesFile } from "@bstudio/server-kit";

/** The request names the published port: the guard refuses any other Host. */
export async function appReady(listenPort: number, publishedPort: number): Promise<boolean> {
  const conn = await Deno.connect({ hostname: "127.0.0.1", port: listenPort });
  try {
    const request = `GET /health/ready HTTP/1.1\r\nHost: localhost:${publishedPort}\r\nConnection: close\r\n\r\n`;
    await conn.write(new TextEncoder().encode(request));
    const head = new Uint8Array(12);
    let read = 0;
    while (read < head.length) {
      const n = await conn.read(head.subarray(read));
      if (n === null) break;
      read += n;
    }
    return new TextDecoder().decode(head.subarray(0, read)) === "HTTP/1.1 200";
  } finally {
    conn.close();
  }
}

/** The engine has published its workers and holds the scheduler lock (42001, 1). */
export async function engineReady(databaseUrl: string, dataDir: string): Promise<boolean> {
  const file = JSON.parse(await Deno.readTextFile(`${dataDir}/engines.json`)) as EnginesFile;
  if (!Array.isArray(file.engines) || file.engines.length === 0) return false;
  const sql = connect(databaseUrl, { max: 1 });
  try {
    const [row] = await sql<{ held: boolean }[]>`
      select exists (select 1 from pg_locks where locktype = 'advisory' and classid = 42001 and objid = 1
        and objsubid = 2 and granted and database = (select oid from pg_database where datname = current_database())) as held`;
    return row.held;
  } finally {
    await sql.end({ timeout: 2 });
  }
}

if (import.meta.main) {
  const env = Deno.env.toObject();
  let healthy = false;
  try {
    if (Deno.args[0] === "app") {
      const listen = Number((env.BSTUDIO_LISTEN || "0.0.0.0:8080").split(":").at(-1));
      healthy = await appReady(listen, Number(env.BSTUDIO_PORT || 8080));
    } else if (Deno.args[0] === "engine") {
      healthy = await engineReady(env.DATABASE_URL, env.BSTUDIO_DATA_DIR || "/data");
    }
  } catch {
    // Not reachable, no engines.json, or unreadable: unhealthy. The services log their own errors.
  }
  Deno.exit(healthy ? 0 : 1);
}
