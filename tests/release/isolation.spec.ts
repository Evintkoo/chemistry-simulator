// Isolation of the shipped stack (FR-902, FR-903, FR-912). Every probe has a control that must
// succeed without the protection, so a probe that cannot work fails the test.
import { connect } from "node:net";
import { networkInterfaces } from "node:os";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { api, newProject, submit, unwrap } from "../integration/helpers/api.ts";
import { fcc, mdParameters } from "../integration/helpers/examples.ts";
import { docker, down, override, PORT, PROJECT, ROOT, shipped, tryShipped, up, type Options } from "./compose.ts";

test.describe.configure({ mode: "serial" });

const LONG_RUNNING = ["postgres", "app", "engine"];
const WORKER = "65532:65532";
const CONTROL = `${PROJECT}-published`;

test.afterAll(async () => {
  await docker("rm", "-f", CONTROL);
  await up();
});

const exec = (service: string, argv: string[], user?: string, o: Options = {}) =>
  tryShipped(["exec", "-T", ...(user ? ["-u", user] : []), service, ...argv], o);
/** True when a TCP connection opens within 5 s. */
const reaches = async (service: string, host: string, port: number, user?: string, o: Options = {}): Promise<boolean> =>
  (await exec(service, ["timeout", "5", "bash", "-c", `exec 3<>/dev/tcp/${host}/${port}`], user, o)).code === 0;
const resolves = async (service: string, name: string, o: Options = {}): Promise<boolean> =>
  (await exec(service, ["timeout", "10", "getent", "ahosts", name], undefined, o)).code === 0;
const containerId = async (service: string): Promise<string> => (await shipped(["ps", "-q", service])).trim();
const inspect = async <T>(id: string): Promise<T> => (JSON.parse((await docker("inspect", id)).stdout) as T[])[0];

type Container = {
  NetworkSettings: { Networks: Record<string, { IPAddress: string; Gateway: string }>; Ports: Record<string, { HostIp: string }[] | null> };
  Mounts: { Source: string; Destination: string }[];
};

async function addressesBehindApp(): Promise<string[]> {
  const app = await inspect<Container>(await containerId("app"));
  const found = ["app", ...Object.values(app.NetworkSettings.Networks).map((n) => n.IPAddress)];
  for (const network of ["appdb", "enginedb", "front"]) {
    const config = await inspect<{ IPAM: { Config: { Gateway?: string }[] } }>(`${PROJECT}_${network}`);
    found.push(...config.IPAM.Config.flatMap((c) => c.Gateway ?? []));
  }
  return found;
}

test("engine and postgres have no route out", async () => {
  for (const service of ["engine", "postgres"]) {
    expect(await reaches(service, "1.1.1.1", 443), service).toBe(false);
    expect(await resolves(service, "example.com"), service).toBe(false);
  }
  // F1: the same probes succeed once engine also joins the ordinary bridge.
  const front = override({ services: { engine: { networks: ["front"] } } });
  await shipped(["up", "-d", "--wait", "--no-deps", "engine"], { overrides: [front] });
  try {
    expect(await reaches("engine", "1.1.1.1", 443, undefined, { overrides: [front] })).toBe(true);
    expect(await resolves("engine", "example.com", { overrides: [front] })).toBe(true);
  } finally {
    await up();
  }
});

test("T-S11 worker cannot reach app", async () => {
  const targets = await addressesBehindApp();
  expect(targets.length).toBeGreaterThanOrEqual(4);
  for (const host of targets) expect(await reaches("engine", host, 8080, WORKER), host).toBe(false);
  // F13: with app also on the engine's network the same probe connects.
  const joined = override({ services: { app: { networks: ["enginedb"] } } });
  await shipped(["up", "-d", "--wait", "--no-deps", "app"], { overrides: [joined] });
  try {
    expect(await reaches("engine", "app", 8080, WORKER, { overrides: [joined] })).toBe(true);
  } finally {
    await up();
  }
});

test("a worker cannot use the database or read its password", async () => {
  const login = (password: string, user?: string) => exec("engine", ["deno", "eval", "--cached-only", `
    import { connect } from "@bstudio/server-kit";
    const sql = connect("postgres://bstudio${password}@postgres:5432/bstudio", { max: 1 });
    try { await sql\`select 1\`; console.log("connected"); } catch (e) { console.log("refused " + (e.code ?? "")); }
    await sql.end({ timeout: 1 });`], user);
  expect(await reaches("engine", "postgres", 5432, WORKER)).toBe(true);
  expect((await login("", WORKER)).stdout).toContain("refused");
  expect((await login(":wrong-password", WORKER)).stdout).toContain("refused 28P01");
  for (const file of ["/secrets/db.env", "/secrets/password"]) {
    const denied = await exec("engine", ["cat", file], WORKER);
    expect(denied.code).not.toBe(0);
    expect(denied.stderr).toContain("Permission denied");
    expect(denied.stdout).toBe("");
  }
  // Control: the scheduler's own user reads the file and connects with it.
  const own = await exec("engine", ["deno", "eval", "--cached-only", "--env-file=/secrets/db.env", `
    import { connect } from "@bstudio/server-kit";
    const sql = connect(Deno.env.get("DATABASE_URL"), { max: 1 });
    await sql\`select 1\`; console.log("connected"); await sql.end();`]);
  expect(own.stdout).toContain("connected");
});

test("no service can write its root filesystem", async () => {
  const touch = (service: string, o: Options = {}) =>
    tryShipped(["--profile", "ops", "run", "--rm", "--no-deps", "-T", "-u", "0", "--entrypoint", "touch", service, "/probe"], o);
  const services = ["init", "preflight", "ops", ...LONG_RUNNING];
  for (const service of services) {
    const refused = await touch(service);
    expect(refused.code, service).not.toBe(0);
    expect(refused.stderr, service).toContain("Read-only file system");
  }
  for (const service of LONG_RUNNING) expect((await exec(service, ["touch", "/probe"], "0")).code, service).not.toBe(0);
  // F2: without the flag the same write succeeds, in every service.
  const writable = override({ services: Object.fromEntries(services.map((s) => [s, { read_only: false }])) });
  for (const service of services) expect((await touch(service, { overrides: [writable] })).code, service).toBe(0);
});

test("app runs without capabilities and engine with exactly five", async () => {
  const status = async (service: string) => (await exec(service, ["cat", "/proc/1/status"])).stdout;
  const app = await status("app");
  expect(app).toMatch(/^Uid:\t1000\t1000/m);
  expect(app).toMatch(/^CapEff:\t0{16}$/m);
  // CHOWN 0, DAC_OVERRIDE 1, KILL 5, SETGID 6, SETUID 7.
  expect(await status("engine")).toMatch(/^CapEff:\t00000000000000e3$/m);
  const image = (await inspect<{ Config: { Image: string } }>(await containerId("engine"))).Config.Image;
  const plain = await docker("run", "--rm", "--entrypoint", "cat", image, "/proc/1/status");
  expect(plain.stdout).toMatch(/^CapEff:\t/m);
  expect(plain.stdout).not.toMatch(/^CapEff:\t00000000000000e3$/m);
});

test("a live worker has a slot uid and an empty environment", async () => {
  const { id } = await newProject("materials", "isolation probe");
  const structure = await unwrap(api().createStructure(id, { source: "inline", structure: fcc(4), parentId: null }));
  const { attempt } = await submit(id, { structureId: structure.id, action: "md", seed: 3, parameters: mdParameters(200_000), inputs: [] });
  const find = async () => (await exec("engine", ["bash", "-c",
    'for p in /proc/[0-9]*; do case "$(tr "\\0" " " < $p/cmdline 2>/dev/null)" in "/opt/workers/"*) echo "${p#/proc/}";; esac; done']))
    .stdout.trim().split("\n")[0];
  await expect.poll(find, { timeout: 120_000 }).not.toBe("");
  const pid = await find();
  const uid = /^Uid:\t(\d+)/m.exec((await exec("engine", ["cat", `/proc/${pid}/status`])).stdout)?.[1];
  expect(["65532", "65533"]).toContain(uid);
  const environment = await exec("engine", ["cat", `/proc/${pid}/environ`], `${uid}:${uid}`);
  expect(environment.code, environment.stderr).toBe(0);
  expect(environment.stdout).toBe("");
  // Control: the same file of the container's own first process is not empty.
  expect((await exec("engine", ["cat", "/proc/1/environ"])).stdout).toContain("BSTUDIO_DATA_DIR=");
  await unwrap(api().cancelAttempt(attempt.id));
});

test("memory beyond the limit is killed by the cgroup", async () => {
  const small = { env: { BSTUDIO_ENGINE_MEMORY: "768m" } };
  await shipped(["up", "-d", "--wait", "--no-deps", "engine"], small);
  try {
    const kills = async () => Number(/^oom_kill (\d+)$/m.exec((await exec("engine", ["cat", "/sys/fs/cgroup/memory.events"], undefined, small)).stdout)?.[1]);
    const allocate = (mib: number) => exec("engine", ["deno", "eval",
      `const a = []; for (let i = 0; i < ${mib}; i++) a.push(new Uint8Array(1 << 20).fill(1)); console.log(a.length);`], undefined, small);
    const before = await kills();
    expect((await allocate(128)).stdout.trim()).toBe("128");
    expect(await kills()).toBe(before);
    expect((await allocate(1024)).code).not.toBe(0);
    expect(await kills()).toBeGreaterThan(before);
  } finally {
    await up();
  }
});

const answers = (host: string, port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = connect({ host, port, timeout: 3000 });
    const done = (open: boolean) => { socket.destroy(); resolve(open); };
    socket.on("connect", () => done(true)).on("error", () => done(false)).on("timeout", () => done(false));
  });

test("the port is published on loopback only", async () => {
  const lan = Object.values(networkInterfaces()).flat().find((a) => a && a.family === "IPv4" && !a.internal)?.address;
  expect(lan, "this laptop needs a network address for the probe").toBeDefined();
  expect(await answers("127.0.0.1", PORT)).toBe(true);
  expect(await answers(lan!, PORT)).toBe(false);
  const app = await inspect<Container>(await containerId("app"));
  expect(Object.values(app.NetworkSettings.Ports).flatMap((p) => p ?? []).map((p) => p.HostIp)).toEqual(["127.0.0.1"]);
  const image = (await inspect<{ Config: { Image: string } }>(await containerId("app"))).Config.Image;
  const started = await docker("run", "-d", "--name", CONTROL, "-p", "0.0.0.0:8099:8080", image, "eval",
    'Deno.serve({ port: 8080, hostname: "0.0.0.0" }, () => new Response("ok"))');
  expect(started.code, started.stderr).toBe(0);
  try {
    await expect.poll(() => answers(lan!, 8099), { timeout: 60_000 }).toBe(true);
  } finally {
    await docker("rm", "-f", CONTROL);
  }
});

test("no container mounts the Docker socket", async () => {
  for (const service of LONG_RUNNING) {
    const mounts = (await inspect<Container>(await containerId(service))).Mounts;
    expect(mounts.length, service).toBeGreaterThan(0);
    for (const m of mounts) expect(`${m.Source} ${m.Destination}`, service).not.toContain("docker.sock");
  }
  expect(readFileSync(join(ROOT, "compose.yaml"), "utf-8")).not.toContain("docker.sock");
});

test("two fresh installs have different passwords", async () => {
  const password = async () => (await exec("engine", ["cat", "/secrets/password"])).stdout;
  await down();
  await up();
  const first = await password();
  await down();
  await up();
  const second = await password();
  expect(first).toHaveLength(43);
  expect(second).toHaveLength(43);
  expect(second === first).toBe(false); // never printed
});
