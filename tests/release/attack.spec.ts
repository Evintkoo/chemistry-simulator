// No web page can drive the app (H3, D24): every mutation route and every other path, with a
// foreign Host or Origin, on the shipped stack.
import { createServer } from "node:http";
import { connect } from "node:net";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { api, newProject, settle, unwrap } from "../integration/helpers/api.ts";
import { h2, scfParameters, seedExamples, type Examples } from "../integration/helpers/examples.ts";
import { BASE, compare, events, PORT, ROOT, snapshot } from "./compose.ts";
import { recipeOf } from "./seed.ts";

type Reply = { status: number; headers: Record<string, string>; body: string };

/** One request as bytes on a socket, so that no client library rewrites Host or Origin. */
function raw(method: string, path: string, headers: Record<string, string>, body: Buffer = Buffer.alloc(0)): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const socket = connect(PORT, "127.0.0.1");
    const chunks: Buffer[] = [];
    const head = Object.entries({ ...headers, "Content-Length": String(body.length), Connection: "close" })
      .map(([name, value]) => `${name}: ${value}\r\n`).join("");
    socket.setTimeout(30_000, () => socket.destroy(new Error(`${method} ${path}: no reply`)));
    socket.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
      // An event stream never ends; its status and headers are all that is asked.
      if (Buffer.concat(chunks).includes("text/event-stream")) socket.end();
    });
    socket.on("error", reject);
    socket.on("close", () => {
      const text = Buffer.concat(chunks).toString();
      const end = text.indexOf("\r\n\r\n");
      const lines = text.slice(0, end).split("\r\n");
      const found = Object.fromEntries(lines.slice(1).map((line) => {
        const colon = line.indexOf(":");
        return [line.slice(0, colon).toLowerCase(), line.slice(colon + 1).trim()];
      }));
      resolve({ status: Number(lines[0]?.split(" ")[1]), headers: found, body: text.slice(end + 4) });
    });
    socket.write(`${method} ${path} HTTP/1.1\r\n${head}\r\n`);
    socket.write(body);
  });
}

const BAD_HOSTS = [
  "evil.example", `evil.example:${PORT}`, "localhost", "localhost:8081", `localhost.:${PORT}`,
  `localhost:${PORT}.evil.example`, `::1:${PORT}`, "[::1]", `[0:0:0:0:0:0:0:1]:${PORT}`, `127.1:${PORT}`,
  `0.0.0.0:${PORT}`, `localhost:${PORT}, evil.example`,
];
const BAD_ORIGINS = [
  null, "null", `http://127.0.0.1:${PORT}`, `https://localhost:${PORT}`, "http://localhost",
  `http://localhost:${PORT}/`, "https://evil.example",
];
const HOST = `localhost:${PORT}`;

/** `method path` of every mutating operation of the contract. */
function operations(): string[] {
  const found: string[] = [];
  let path = "";
  for (const line of readFileSync(join(ROOT, "packages/contracts/openapi.yaml"), "utf8").split("\n")) {
    const named = /^ {2}(\/\S+):\s*$/.exec(line);
    if (named) path = named[1]!;
    const method = /^ {4}(post|put|patch|delete):/.exec(line);
    if (method) found.push(`${method[1]!.toUpperCase()} ${path}`);
  }
  return found;
}

type Case = { path: string; json?: unknown; body?: Buffer; type?: string; headers?: Record<string, string> };

async function cases(examples: Examples): Promise<Record<string, Case>> {
  const client = api();
  const { projectId: materials, md, cancelledMd } = examples.materials;
  const { projectId: quantum, h2: h2Run, h2o } = examples.quantum;
  const scratch = (await newProject("materials", "scratch")).id;
  const molecule = await unwrap(client.createStructure(quantum, { source: "inline", structure: h2(), parentId: null }));
  const recipe = { structureId: molecule.id, action: "scf" as const, seed: 1, inputs: [], parameters: scfParameters() };
  const preferences = await unwrap(client.getPreferences());
  const xyz = '1\nLattice="10 0 0 0 10 0 0 0 10"\nA 0 0 0\n';
  const form = "--b\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.xyz\"\r\n\r\n" + xyz +
    "\r\n--b\r\nContent-Disposition: form-data; name=\"options\"\r\n\r\n" +
    JSON.stringify({ format: "extxyz", units: "lj_reduced" }) + "\r\n--b--\r\n";
  const api1 = "/api/v1";
  const key = (name: string) => ({ "Idempotency-Key": `attack-${name}-${Date.now()}` });
  return {
    "POST /api/v1/projects": { path: `${api1}/projects`, json: { name: "attack", edition: "materials" } },
    "PATCH /api/v1/projects/{pid}": { path: `${api1}/projects/${scratch}`, json: { name: "renamed" }, headers: { "If-Match": "1" } },
    "POST /api/v1/projects/{pid}/restore": { path: `${api1}/projects/${materials}/restore` },
    "PUT /api/v1/projects/{pid}/draft": { path: `${api1}/projects/${scratch}/draft`, json: { structure: null, recipe: null }, headers: { "If-Match": "0" } },
    "POST /api/v1/projects/{pid}/imports": { path: `${api1}/projects/${materials}/imports`, body: Buffer.from(form), type: "multipart/form-data; boundary=b" },
    "POST /api/v1/projects/{pid}/structures": { path: `${api1}/projects/${quantum}/structures`, json: { source: "inline", structure: h2(), parentId: null } },
    "POST /api/v1/projects/{pid}/recipes/validate": { path: `${api1}/projects/${quantum}/recipes/validate`, json: recipe },
    "POST /api/v1/projects/{pid}/recipes": { path: `${api1}/projects/${quantum}/recipes`, json: recipe },
    "POST /api/v1/projects/{pid}/jobs": { path: `${api1}/projects/${quantum}/jobs`, json: { recipeId: await recipeOf(h2Run) }, headers: key("job") },
    "POST /api/v1/attempts/{aid}/cancel": { path: `${api1}/attempts/${md}/cancel` },
    "POST /api/v1/attempts/{aid}/retry": { path: `${api1}/attempts/${cancelledMd}/retry`, headers: key("retry") },
    "POST /api/v1/attempts/{aid}/resume": { path: `${api1}/attempts/${cancelledMd}/resume`, headers: key("resume") },
    // The run is final, so the accepted request is answered 409.
    "PUT /api/v1/attempts/{aid}/live-control": { path: `${api1}/attempts/${md}/live-control`, json: { paused: false, stepsPerSecond: 0 } },
    "POST /api/v1/comparisons": { path: `${api1}/comparisons`, json: { attemptIds: [h2Run, h2o], allowModelDifference: true } },
    "POST /api/v1/studies": { path: `${api1}/studies`, json: { projectId: quantum, recipeId: await recipeOf(h2Run), kind: "bond_scan", distancesBohr: [1.4] }, headers: key("study") },
    "POST /api/v1/exports": { path: `${api1}/exports`, json: { attemptIds: [md] }, headers: key("export") },
    "PATCH /api/v1/preferences": { path: `${api1}/preferences`, json: { theme: "light" }, headers: { "If-Match": String(preferences.rowVersion) } },
    "POST /api/v1/diagnostics/export": { path: `${api1}/diagnostics/export`, json: { attemptIds: [md] } },
    // Last, so that the good round leaves the other routes their project.
    "DELETE /api/v1/projects/{pid}": { path: `${api1}/projects/${scratch}` },
  };
}

function send(method: string, c: Case, host: string, origin: string | null): Promise<Reply> {
  const body = c.body ?? (c.json === undefined ? Buffer.alloc(0) : Buffer.from(JSON.stringify(c.json)));
  const headers: Record<string, string> = { Host: host, ...c.headers };
  if (origin !== null) headers.Origin = origin;
  if (body.length > 0) headers["Content-Type"] = c.type ?? "application/json";
  return raw(method, c.path, headers, body);
}

/** Until no run or export is under way, so that two snapshots can be compared. */
async function quiet(): Promise<void> {
  const client = api();
  for (const state of ["queued", "starting", "running", "cancelling", "finalizing"] as const) {
    for (const item of (await unwrap(client.listJobs({ state }))).items) await settle(item.attempt.id, 300_000);
  }
  await new Promise((done) => setTimeout(done, 5_000));
}

const state = async (): Promise<string> => {
  const file = join(mkdtempSync(join(tmpdir(), "attack-")), "snapshot.json");
  await snapshot(file);
  return file;
};
const unchanged = async (before: string): Promise<void> => {
  const result = await compare(before, await state());
  expect(result.code, result.stdout + result.stderr).toBe(0);
};

test("T-S12 foreign origin changes nothing", async () => {
  const examples = await seedExamples();
  const table = await cases(examples);
  expect(operations()).toHaveLength(19);
  expect(Object.keys(table).sort()).toEqual(operations().sort());

  const replies: Reply[] = [];
  for (const [operation, c] of Object.entries(table)) {
    const reply = await send(operation.split(" ")[0]!, c, HOST, BASE);
    expect(reply.status, `${operation} with a good origin`).not.toBe(404);
    expect(reply.status, operation).not.toBe(403);
    replies.push(reply);
  }
  await quiet();

  const before = await state();
  const logged = (await events("app", "request_refused")).length;
  let sent = 0;
  for (const [operation, c] of Object.entries(table)) {
    const method = operation.split(" ")[0]!;
    for (const [host, origin] of [[HOST, "https://evil.example"], ["evil.example", BASE]] as const) {
      const reply = await send(method, c, host, origin);
      expect(reply.status, `${operation} host ${host} origin ${origin}`).toBe(403);
      replies.push(reply);
      sent += 1;
    }
  }
  const project = table["POST /api/v1/projects"]!;
  for (const host of BAD_HOSTS) {
    expect((await raw("GET", "/api/v1/projects", { Host: host })).status, `Host ${host}`).toBe(403);
    sent += 1;
  }
  for (const origin of BAD_ORIGINS) {
    expect((await send("POST", project, HOST, origin)).status, `Origin ${origin}`).toBe(403);
    sent += 1;
  }
  for (const path of ["/", "/about", "/health/live", "/health/ready", "/api/v1/health/ready", `/api/v1/attempts/${examples.materials.md}/events`]) {
    const reply = await raw("GET", path, { Host: "evil.example" });
    expect(reply.status, path).toBe(403);
    replies.push(reply, await raw("GET", path, { Host: HOST }));
    sent += 1;
  }
  for (const reply of replies) {
    expect(Object.keys(reply.headers).filter((name) => name.startsWith("access-control-"))).toEqual([]);
  }
  expect((await events("app", "request_refused")).length - logged).toBe(sent);
  await unchanged(before);
});

const PAGE = `<!doctype html><title>another site</title>
<form id="plain" method="post" enctype="text/plain" action="${BASE}/api/v1/projects" target="a"><input name='{"name":"x","edition":"materials","ignored":"' value='"}'></form>
<form id="upload" method="post" enctype="multipart/form-data" action="${BASE}/api/v1/projects" target="b"><input name="name" value="x"></form>
<iframe name="a"></iframe><iframe name="b"></iframe>
<script>
document.getElementById("plain").submit();
document.getElementById("upload").submit();
fetch("${BASE}/api/v1/projects", { method: "POST", mode: "no-cors", body: JSON.stringify({ name: "x", edition: "materials" }) });
</script>`;

test("T-S12 foreign origin changes nothing from a real page", async ({ page }) => {
  await quiet();
  // At least one row, so that the snapshot is not empty.
  await newProject("materials", "kept");
  const before = await state();
  const logged = (await events("app", "request_refused")).length;
  const server = createServer((_, response) => response.writeHead(200, { "content-type": "text/html" }).end(PAGE));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    const { port } = server.address() as { port: number };
    await page.goto(`http://127.0.0.1:${port}/`);
    await expect.poll(async () => (await events("app", "request_refused")).length - logged).toBe(3);
  } finally {
    server.close();
  }
  await unchanged(before);
});
