// First start and its failures (FR-905). Each test leaves a running stack behind.
import { writeFileSync, mkdtempSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { api, newProject, unwrap } from "../integration/helpers/api.ts";
import { docker, down, events, override, PORT, PROJECT, shipped, tryShipped, up } from "./compose.ts";

test.afterAll(async () => {
  await down();
  await up();
});

const listen = (port: number): Promise<Server> =>
  new Promise((resolve, reject) => {
    const server = createServer().once("error", reject).listen(port, "127.0.0.1", () => resolve(server));
  });

const running = async (service: string): Promise<boolean> => (await shipped(["ps", "--status", "running", "-q", service])).trim() !== "";

test("port taken", async () => {
  const project = await newProject("materials", "survives a port change");
  await down({}, false);
  const holder = await listen(PORT);
  try {
    const refused = await tryShipped(["up", "-d", "--wait"]);
    expect(refused.code).not.toBe(0);
    expect(refused.stderr).toContain(String(PORT));
    await down({}, false);
    await up({ env: { BSTUDIO_PORT: "8090" } });
    const reply = await fetch("http://localhost:8090/api/v1/projects");
    expect(reply.status).toBe(200);
    expect(((await reply.json()) as { items: { id: string }[] }).items.map((p) => p.id)).toContain(project.id);
  } finally {
    holder.close();
    await down({}, false);
    await up();
  }
  expect((await unwrap(api().listProjects({ edition: "materials" }))).items.map((p) => p.id)).toContain(project.id);
});

test("low memory", async () => {
  await down({}, false);
  // F4: a Docker with 2 GB, as preflight reads it.
  const meminfo = join(mkdtempSync(join(tmpdir(), "bstudio-meminfo-")), "meminfo");
  writeFileSync(meminfo, "MemTotal: 2097152 kB\n", { mode: 0o644 });
  const small = override({
    services: { preflight: { command: ["--meminfo", "/test-meminfo"], volumes: [`${meminfo}:/test-meminfo:ro`] } },
  });
  const failed = await tryShipped(["up", "-d", "--wait"], { overrides: [small] });
  expect(failed.code).not.toBe(0);
  const [event] = await events("preflight", "preflight_failed", { overrides: [small] });
  expect(event).toMatchObject({ level: "error", service: "ops", reason: "low_memory", observed: 2048, required: 3584 });
  expect(await running("app")).toBe(false);
  await down({ overrides: [small] }, false);
});

test("a lost secret volume is reported as database", async () => {
  await up();
  await down({}, false);
  expect((await docker("volume", "rm", `${PROJECT}_secrets`)).code).toBe(0);
  const failed = await tryShipped(["up", "-d", "--wait"]);
  expect(failed.code).not.toBe(0);
  const [event] = await events("preflight", "preflight_failed");
  expect(event).toMatchObject({ reason: "database" });
  expect(await running("app")).toBe(false);
});
