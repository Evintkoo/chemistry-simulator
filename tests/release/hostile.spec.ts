// No crafted file or body can break the app (H3), and nothing a user typed reaches the logs (S18).
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { api, newProject, settle, submit, unwrap } from "../integration/helpers/api.ts";
import { h2, scfParameters } from "../integration/helpers/examples.ts";
import { BASE, compare, docker, journey, shipped, SPEC_DIR, snapshot } from "./compose.ts";

const work = mkdtempSync(join(tmpdir(), "hostile-"));
execFileSync("python3", [join(SPEC_DIR, "hostile", "make.py"), work]);
const file = (name: string): Buffer<ArrayBuffer> => readFileSync(join(work, name)) as Buffer<ArrayBuffer>;

const post = (path: string, body: BodyInit, type?: string): Promise<Response> =>
  fetch(`${BASE}/api/v1${path}`, { method: "POST", body, headers: { Origin: BASE, ...(type ? { "Content-Type": type } : {}) } });

function upload(projectId: string, content: Buffer<ArrayBuffer>, filename: string): Promise<Response> {
  const form = new FormData();
  form.set("file", new Blob([content]), filename);
  form.set("options", JSON.stringify({ format: "extxyz", units: "lj_reduced", cell: [10, 10, 10] }));
  return post(`/projects/${projectId}/imports`, form);
}

async function containers(): Promise<string> {
  const ids = (await shipped(["ps", "-q"])).split("\n").filter(Boolean);
  const done = await docker("inspect", "--format", "{{.Name}} {{.RestartCount}} {{.State.StartedAt}}", ...ids);
  expect(done.code, done.stderr).toBe(0);
  return done.stdout;
}

async function stored(): Promise<{ snapshot: string; imports: string }> {
  const out = join(mkdtempSync(join(tmpdir(), "hostile-state-")), "snapshot.json");
  await snapshot(out);
  return { snapshot: out, imports: await shipped(["run", "--rm", "-T", "--entrypoint", "find", "ops", "/data", "-path", "/data/imports/*", "-type", "f"]) };
}

test("T-S12 hostile upload stores nothing", async () => {
  const project = (await newProject("materials", "hostile")).id;
  const before = await stored();
  const running = await containers();
  const refused = async (name: string, reply: Response) => {
    expect([400, 403, 413, 422], `${name}: ${reply.status}`).toContain(reply.status);
    await reply.arrayBuffer();
  };
  for (const name of ["too_big.xyz", "bad_utf8.xyz", "long_line.xyz", "huge_count.xyz", "nan.xyz", "bomb.xyz", "gzip.xyz", "tar.xyz"]) {
    await refused(name, await upload(project, file(name), name));
  }
  await refused("a traversal filename", await upload(project, file("passwd"), "../../etc/passwd"));

  const parts = Array.from({ length: 1000 }, (_, i) => `--b\r\nContent-Disposition: form-data; name="p${i}"\r\n\r\nx\r\n`).join("") + "--b--\r\n";
  await refused("1000 parts", await post(`/projects/${project}/imports`, parts, "multipart/form-data; boundary=b"));
  const deep = "[".repeat(33) + "]".repeat(33);
  await refused("depth 33", await post(`/projects/${project}/structures`, deep, "application/json"));
  const big = `"${"x".repeat(8 * 1024 * 1024 - 1)}"`;
  expect(big.length).toBe(8 * 1024 * 1024 + 1);
  await refused("8 MiB + 1", await post(`/projects/${project}/structures`, big, "application/json"));

  const largest = file("max_size.xyz");
  const replies = await Promise.all(Array.from({ length: 64 }, () => upload(project, largest, "max.xyz")));
  // The app reads one large body at a time (512 MiB container); those that waited too long are told to come back.
  for (const reply of replies) {
    if (reply.status === 429) expect(reply.headers.get("retry-after"), "a busy reply").toBeTruthy();
    else expect(reply.status, "64 concurrent maximum uploads").toBe(422);
    await reply.arrayBuffer();
  }
  expect(replies.some((reply) => reply.status === 422), "at least one upload was read").toBe(true);

  expect(await containers()).toBe(running);
  expect((await fetch(`${BASE}/health/ready`)).status).toBe(200);
  const after = await stored();
  expect(after.imports).toBe(before.imports);
  const same = await compare(before.snapshot, after.snapshot);
  expect(same.code, same.stdout + same.stderr).toBe(0);
});

const HOSTILE_NAME = "../../x<script>";

test("T-S12 hostile upload stores nothing outside an export", async ({ page }) => {
  const client = api();
  const project = (await newProject("quantum", HOSTILE_NAME)).id;
  const structure = await unwrap(client.createStructure(project, { source: "inline", structure: h2(), parentId: null }));
  const job = await submit(project, { structureId: structure.id, action: "scf", seed: 1, inputs: [], parameters: scfParameters() });
  await settle(job.attempt.id, 120_000);
  const created = await unwrap(client.createExport({ attemptIds: [job.attempt.id] }, { idempotencyKey: `hostile-${Date.now()}` }));
  await expect.poll(async () => (await unwrap(client.getExport(created.id))).state, { timeout: 120_000 }).toBe("succeeded");
  const zip = join(work, "export.zip");
  writeFileSync(zip, Buffer.from(await (await fetch(client.exportDownloadUrl(created.id))).arrayBuffer()));
  const names = JSON.parse(execFileSync("python3", ["-I", "-c",
    "import json,sys,zipfile\nprint(json.dumps(zipfile.ZipFile(sys.argv[1]).namelist()))", zip], { encoding: "utf8" })) as string[];
  expect(names.length).toBeGreaterThan(0);
  for (const name of names) {
    expect(name.startsWith("/") || name.split("/").includes("..") || name.includes("\\"), name).toBe(false);
  }

  const dialogs: string[] = [];
  page.on("dialog", (d) => dialogs.push(d.message()));
  await page.goto(`${BASE}/simulations`);
  await expect(page.getByText(HOSTILE_NAME).first()).toBeVisible();
  expect(await page.locator("main script").count()).toBe(0);
  expect(dialogs).toEqual([]);
});

const MARKERS = ["MARKER-PROJECT-4c1f", "MARKER-FILE-9b2e", "1.2345678901"];

test("test_marker_never_in_logs", async () => {
  const examples = await journey();
  const client = api();
  const project = (await newProject("materials", MARKERS[0]!)).id;
  const xyz = Buffer.from(`1\nLattice="10 0 0 0 10 0 0 0 10"\nA ${MARKERS[2]} 0 0\n`) as Buffer<ArrayBuffer>;
  const preview = await upload(project, xyz, `${MARKERS[1]}.xyz`);
  expect(preview.status).toBe(200);
  const { importId } = (await preview.json()) as { importId: string };
  await unwrap(client.createStructure(project, {
    source: "import", importId, options: { format: "extxyz", units: "lj_reduced" }, parentId: null,
  }));
  // One refused request too, so that the error path is in the logs.
  await (await upload(project, file("nan.xyz"), `${MARKERS[1]}.xyz`)).arrayBuffer();

  const logs = await shipped(["logs", "--no-color"]);
  expect(logs).toContain("http_request");
  const diagnostics = JSON.stringify(await unwrap(client.exportDiagnostics({ attemptIds: [examples.materials.md, examples.quantum.h2] })));
  for (const marker of MARKERS) {
    expect(logs.split(marker).length - 1, `logs: ${marker}`).toBe(0);
    expect(diagnostics.split(marker).length - 1, `diagnostics: ${marker}`).toBe(0);
  }
});
