import { readFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { api, unwrap } from "../integration/helpers/api.ts";
import { seedExamples } from "../integration/helpers/examples.ts";
import { BASE, composeArgs, docker, PORT, PROJECT, ROOT, shipped, tryShipped } from "./compose.ts";

const read = (path: string): string => readFileSync(join(ROOT, path), "utf-8");
const versions = JSON.parse(read("architecture/versions.json")) as { images: Record<string, string> };
const VERSION = read("release/VERSION").trim();
const SERVICES = ["init", "postgres", "preflight", "app", "engine", "ops"];
const LONG_RUNNING = ["postgres", "app", "engine"];
const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; worker-src 'self'; img-src 'self'; font-src 'self'; " +
  "connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

type Service = Record<string, unknown> & {
  image: string; user?: string; read_only?: boolean; cap_drop?: string[]; cap_add?: string[]; security_opt?: string[];
  mem_limit?: string; memswap_limit?: string; pids_limit?: number; restart?: string;
  logging?: { driver: string; options: Record<string, string> }; tmpfs?: string[];
  networks?: Record<string, unknown>; volumes?: { type: string; source?: string; target: string }[];
  ports?: { host_ip?: string; published?: string; target: number }[];
};
type Model = { services: Record<string, Service>; networks: Record<string, { internal?: boolean }> };

const model = async (): Promise<Model> =>
  JSON.parse(await shipped(["--profile", "ops", "config", "--format", "json"], { env: { BSTUDIO_PORT: String(PORT) } })) as Model;

const get = (path: string): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }> =>
  new Promise((resolve, reject) => {
    const req = request(`${BASE}${path}`, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (b: Buffer) => chunks.push(b));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    });
    req.on("error", reject);
    req.end();
  });

test("T-FR-903 compose refuses a user project", () => {
  expect(() => composeArgs(["down", "-v"], { project: "bstudio" })).toThrow("refusing compose project bstudio");
  expect(composeArgs(["ps"]).slice(0, 3)).toEqual(["compose", "-p", PROJECT]);
});

test("image pins match versions.json and the version default matches release/VERSION", async () => {
  const pins: Record<string, string> = { PYTHON: "python", UBUNTU: "ubuntu", NODE: "node", DENO: "deno", POSTGRES: "postgres" };
  let checked = 0;
  for (const file of ["images/engine.Dockerfile", "images/app.Dockerfile", "images/ops.Dockerfile"]) {
    for (const [, name, image] of read(file).matchAll(/^ARG (PYTHON|UBUNTU|NODE|DENO|POSTGRES)=(\S+)$/gm)) {
      expect(image, `${file} ${name}`).toBe(versions.images[pins[name]]);
      checked++;
    }
    for (const [, from] of read(file).matchAll(/^FROM (\S+)/gm)) expect(from, file).toMatch(/^\$\{[A-Z]+\}$|^build$/);
  }
  expect(checked).toBe(8);
  const { services } = await model();
  expect(services.postgres.image).toBe(versions.images.postgres);
  for (const [name, image] of [["app", "app"], ["engine", "engine"], ["init", "ops"], ["preflight", "ops"], ["ops", "ops"]]) {
    // The clone under test gives its images the project's names (compose.ts); the shipped file keeps the plain ones.
    expect(services[name].image).toBe(`localhost/${PROJECT}-${image}:${VERSION}`);
    expect(read("compose.yaml")).toContain(`image: localhost/bstudio-${image}:\${BSTUDIO_VERSION:-${VERSION}}`);
  }
  expect(read("compose.yaml")).not.toMatch(/BSTUDIO_VERSION:-(?!0\.1\.0\})/);
  expect(VERSION).toBe("0.1.0");
});

test("every container is hardened, limited and keeps capped logs", async () => {
  const { services, networks } = await model();
  expect(Object.keys(services).sort()).toEqual([...SERVICES].sort());
  for (const name of SERVICES) {
    const s = services[name];
    expect(s.read_only, name).toBe(true);
    expect(s.cap_drop, name).toEqual(["ALL"]);
    expect(s.security_opt, name).toEqual(["no-new-privileges:true"]);
    expect(Number(s.mem_limit), name).toBeGreaterThan(0);
    expect(s.memswap_limit, name).toBe(s.mem_limit);
    expect(s.pids_limit, name).toBe(256);
    expect(s.logging, name).toEqual({ driver: "json-file", options: { "max-file": "3", "max-size": "10m" } });
    if (name !== "engine") expect(s.user, `${name} is not root`).toMatch(/^[1-9]/);
    if (name !== "engine") expect(s.cap_add, name).toBeUndefined();
  }
  for (const name of LONG_RUNNING) expect(services[name].restart, name).toBe("unless-stopped");
  expect(services.engine.user).toBe("0:1000");
  expect(services.engine.cap_add?.sort()).toEqual(["CHOWN", "DAC_OVERRIDE", "KILL", "SETGID", "SETUID"]);
  expect(Object.keys(services.app.networks ?? {}).sort()).toEqual(["appdb", "front"]);
  expect(Object.keys(services.engine.networks ?? {})).toEqual(["enginedb"]);
  expect(Object.keys(services.postgres.networks ?? {}).sort()).toEqual(["appdb", "enginedb"]);
  expect([networks.appdb.internal, networks.enginedb.internal, networks.front.internal ?? false]).toEqual([true, true, false]);
  expect(Object.entries(services).filter(([, s]) => s.ports !== undefined).map(([name]) => name)).toEqual(["app"]);
  expect(services.app.ports?.map((p) => [p.host_ip, p.published, p.target])).toEqual([["127.0.0.1", String(PORT), 8080]]);
  expect(JSON.stringify(services)).not.toContain("docker.sock");
  // Shipped files mount no host folder.
  for (const name of SERVICES) for (const v of services[name].volumes ?? []) expect(v.type, name).toBe("volume");
});

test("the services that run together fit in a 4 GB Docker and /work is on disk", async () => {
  const { services } = await model();
  const mib = [...LONG_RUNNING, "ops"].reduce((sum, name) => sum + Number(services[name].mem_limit) / 1024 ** 2, 0);
  expect(mib).toBe(384 + 512 + 2304 + 256);
  expect(mib).toBeLessThan(3584);
  expect(services.engine.volumes?.find((v) => v.target === "/work")).toMatchObject({ type: "volume", source: "work" });
  expect(services.engine.tmpfs).toEqual(["/tmp:mode=0700"]);
});

test("the worker manifests declare no network capability", () => {
  const manifests = ["apps/bmat-cli", "apps/bqchem-cli", "packages/blood-core", "packages/materials-engine", "packages/quantum-engine"];
  for (const dir of manifests) {
    const text = read(`${dir}/package.blood`);
    expect(text).toContain("caps:");
    expect(text, dir).not.toMatch(/\.Net\b/);
  }
});

test("headers: CSP, immutable assets, no-cache index and no-store API", async () => {
  const index = await get("/");
  expect(index.status).toBe(200);
  expect(index.headers["content-security-policy"]).toBe(CSP);
  expect(index.headers["cache-control"]).toBe("no-cache");
  expect(index.headers["x-app-version"]).toBe(VERSION);
  const asset = /\/assets\/[^"']+\.js/.exec(index.body)?.[0];
  expect(asset).toBeDefined();
  const script = await get(asset!);
  expect(script.status).toBe(200);
  expect(script.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
  expect((await get("/api/v1/capabilities")).headers["cache-control"]).toBe("no-store");
});

test("the healthchecks pass, the app's with the published port", async () => {
  for (const service of LONG_RUNNING) {
    const id = (await shipped(["ps", "-q", service])).trim();
    const state = await docker("inspect", "--format", "{{.State.Health.Status}}", id);
    expect(state.stdout.trim(), service).toBe("healthy");
  }
  const app = ["exec", "-T", "app", "deno", "run", "--cached-only", "-A", "/app/healthcheck.ts", "app"];
  expect((await tryShipped(app)).code).toBe(0);
  // With another port in the Host header the guard refuses, so the check fails.
  const wrong = ["exec", "-T", "-e", "BSTUDIO_PORT=8999", "app", "deno", "run", "--cached-only", "-A", "/app/healthcheck.ts", "app"];
  expect((await tryShipped(wrong)).code).toBe(1);
});

test("both starters run on the shipped engines", async () => {
  const examples = await seedExamples();
  const client = api();
  const runs = { ...examples.materials, ...examples.quantum } as Record<string, string>;
  const special: Record<string, string> = { cancelledMd: "cancelled", nonconverged: "nonconverged" };
  let checked = 0;
  for (const [name, id] of Object.entries(runs)) {
    if (name === "projectId") continue;
    expect((await unwrap(client.getAttempt(id))).state, name).toBe(special[name] ?? "succeeded");
    checked++;
  }
  expect(checked).toBeGreaterThanOrEqual(11);
});
