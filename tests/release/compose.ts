// The shipped stack under test: compose.yaml as project bstudio-09ship on port 8089, always built
// from a full clone of this tree (R3). Also the Playwright global setup of tests/release.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Examples } from "../integration/helpers/examples.ts";

export const ROOT = fileURLToPath(new URL("../..", import.meta.url));
export const SPEC_DIR = join(ROOT, "tests", "release");
export const SHIP = join(ROOT, ".dev", "ship");
export const PROJECT = "bstudio-09ship";
export const PORT = 8089;
export const BASE = `http://localhost:${PORT}`;

export type Options = {
  /** Extra compose files, laid over compose.yaml. */
  overrides?: readonly string[];
  project?: string;
  /** The source tree that is built and run; the clone of this one unless given. */
  dir?: string;
  env?: Record<string, string>;
  stdin?: string;
};
export type Done = { code: number; stdout: string; stderr: string };

/** Refuses any project that could be a user's own. */
export function composeArgs(args: readonly string[], o: Options = {}): string[] {
  const project = o.project ?? PROJECT;
  if (!project.startsWith(PROJECT)) throw new Error(`refusing compose project ${project}: tests touch only ${PROJECT}`);
  const files = [join(o.dir ?? SHIP, "compose.yaml"), ...(o.overrides ?? [])];
  return ["compose", "-p", project, ...files.flatMap((f) => ["-f", f]), ...args];
}

export function run(command: string, args: readonly string[], o: { env?: Record<string, string>; stdin?: string; cwd?: string } = {}): Promise<Done> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...args], { cwd: o.cwd ?? ROOT, env: { ...process.env, ...o.env } });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on("data", (b: Buffer) => out.push(b));
    child.stderr.on("data", (b: Buffer) => err.push(b));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(err).toString() }));
    child.stdin.on("error", () => {});
    child.stdin.end(o.stdin ?? "");
  });
}

export const docker = (...args: string[]): Promise<Done> => run("docker", args);

/** A non-zero exit is returned, not thrown. */
export function tryShipped(args: readonly string[], o: Options = {}): Promise<Done> {
  return run("docker", composeArgs(args, o), {
    env: { BSTUDIO_PORT: String(PORT), BSTUDIO_SPEC_DIR: SPEC_DIR, ...o.env },
    stdin: o.stdin,
  });
}

export async function shipped(args: readonly string[], o: Options = {}): Promise<string> {
  const done = await tryShipped(args, o);
  if (done.code !== 0) throw new Error(`docker compose ${args.join(" ")} exited ${done.code}:\n${done.stderr}`);
  return done.stdout;
}

/** An override file written for one test; compose reads JSON as YAML. */
export function override(content: object): string {
  const file = join(mkdtempSync(join(tmpdir(), "bstudio-override-")), "override.yaml");
  writeFileSync(file, JSON.stringify(content));
  return file;
}

export async function cloneTree(dest: string): Promise<void> {
  rmSync(dest, { recursive: true, force: true });
  const done = await run("python3", ["tools/release_clone.py", "--dest", dest, "--worktree", ROOT]);
  if (done.code !== 0) throw new Error(`release_clone.py failed: ${done.stderr}`);
  // Images of the tests' own names: building here must not replace the tags a user's stack starts from.
  const compose = join(dest, "compose.yaml");
  writeFileSync(compose, readFileSync(compose, "utf-8").replaceAll("localhost/bstudio-", `localhost/${PROJECT}-`));
}

export const up = (o: Options = {}): Promise<string> => shipped(["up", "-d", "--wait", "--wait-timeout", "600"], o);
export const down = (o: Options = {}, volumes = true): Promise<string> =>
  shipped(["down", "--remove-orphans", ...(volumes ? ["--volumes"] : [])], o);

/** One JSON event per matching log line of a service. */
export async function events(service: string, event: string, o: Options = {}): Promise<Record<string, unknown>[]> {
  const text = await shipped(["logs", "--no-color", "--no-log-prefix", service], o);
  return text.split("\n").filter((line) => line.startsWith('{"')).map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter((line) => line.event === event);
}

/** `docker compose run --rm ops ...`. */
export const ops = (args: readonly string[], o: Options = {}): Promise<Done> => tryShipped(["run", "--rm", "-T", "ops", ...args], o);

/** The state of the installation as release_verify.py sees it, saved to `file` on this laptop. */
export async function snapshot(file: string, o: Options = {}): Promise<void> {
  const text = await shipped(["run", "--rm", "-T", "--entrypoint", "python3", "ops", "/app/tools/release_verify.py", "snapshot", "--out", "-"], o);
  writeFileSync(file, text);
}

export const compare = (a: string, b: string): Promise<Done> =>
  run("uv", ["run", "--frozen", "--project", ROOT, "python", "tools/release_verify.py", "compare", a, b]);

export type Journey = Examples & { exportId: string };

/** Both starters through the API with the real engines, and one export. */
export async function journey(): Promise<Journey> {
  const { seedExamples } = await import("../integration/helpers/examples.ts");
  const { api, unwrap } = await import("../integration/helpers/api.ts");
  const examples = await seedExamples();
  const client = api();
  const created = await unwrap(client.createExport({ attemptIds: [examples.materials.md, examples.quantum.h2] }, { idempotencyKey: `journey-${Date.now()}` }));
  for (const deadline = Date.now() + 120_000;;) {
    const current = await unwrap(client.getExport(created.id));
    if (current.state === "succeeded") return { ...examples, exportId: created.id };
    if (current.state === "failed" || Date.now() > deadline) throw new Error(`the export is ${current.state} (${current.errorCode})`);
    await new Promise((done) => setTimeout(done, 200));
  }
}

/** Global setup: a fresh clone and a fresh stack; the teardown erases only this project. */
export default async function globalSetup(): Promise<() => Promise<void>> {
  await cloneTree(SHIP);
  await down();
  // Without it `up` would test whatever images an earlier tree left behind.
  await shipped(["build"]);
  await up();
  return async () => {
    if (process.env.BSTUDIO_KEEP !== "1") await down();
  };
}
