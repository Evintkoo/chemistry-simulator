// Asks each worker binary what it can do, through the same limited spawn as a run, and publishes it.
import type { Config, Engine, EnginesFile, Log } from "@bstudio/server-kit";
import { validateContract } from "@bstudio/contracts";
import { sha256Hex } from "@bstudio/domain-core/base";
import { limitArgv, reapSlot, slotId, spawnOptions } from "./limits.ts";

const CAPABILITY_LIMITS = { memoryBudgetMib: 256, outputBytes: 1048576, wallLimitS: 10 };
const MEMORY_MAX_PATH = "/sys/fs/cgroup/memory.max";

/** MiB of a cgroup v2 `memory.max` file; null for `max` (no limit). */
export function parseMemoryMax(text: string): number | null {
  const bytes = text.trim();
  return /^[0-9]+$/.test(bytes) ? Math.floor(Number(bytes) / 1048576) : null;
}

export async function engineMemoryMib(path = MEMORY_MAX_PATH): Promise<number> {
  let text = "max";
  try {
    text = await Deno.readTextFile(path);
  } catch (e) {
    if (!(e instanceof Deno.errors.NotFound)) throw e;
  }
  return parseMemoryMax(text) ?? Math.floor(Deno.systemMemoryInfo().total / 1048576);
}

type Capabilities = { engine_version: string; features: string[] };

async function askCapabilities(path: string, workDir: string, timeoutMs: number): Promise<Capabilities> {
  const dir = `${workDir}/capabilities`;
  const id = slotId(0);
  await Deno.remove(dir, { recursive: true }).catch((e) => {
    if (!(e instanceof Deno.errors.NotFound)) throw e;
  });
  for (const [sub, owner, mode] of [["", 0, 0o750], ["/in", 0, 0o550], ["/out", id, 0o700]] as const) {
    await Deno.mkdir(`${dir}${sub}`);
    // chmod first: without CAP_FOWNER, root cannot change the mode of what it gave away.
    await Deno.chmod(`${dir}${sub}`, mode);
    await Deno.chown(`${dir}${sub}`, owner, id);
  }
  const argv = limitArgv(CAPABILITY_LIMITS, [path, "worker", "--in", `${dir}/in`, "--out", `${dir}/out`]);
  const child = new Deno.Command(argv[0], { ...spawnOptions(0, dir), args: argv.slice(1) }).spawn();
  // Only the direct process: whatever still holds the pipes afterwards is reaped below.
  const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
  try {
    const writer = child.stdin.getWriter();
    const request = { protocol: "1.0", type: "request", request_id: "capabilities", action: "capabilities" };
    await writer.write(new TextEncoder().encode(JSON.stringify(request) + "\n")).then(() => writer.close())
      .catch(() => {});
    const { success, stdout } = await child.output();
    if (!success) throw new Error("the worker did not answer the capabilities request");
    const reply = JSON.parse(new TextDecoder().decode(stdout).split("\n")[0]);
    if (!validateContract("protocol", reply).ok || reply.type !== "capabilities") {
      throw new Error("the capabilities reply is not valid");
    }
    return reply;
  } finally {
    clearTimeout(timer);
    await reapSlot(0);
    await Deno.remove(dir, { recursive: true });
  }
}

/** Registers every entry of the workers file and writes `engines.json`. Any failure stops start-up. */
export async function registerEngines(
  config: Config,
  options: { log?: Log; timeoutMs?: number } = {},
): Promise<Engine[]> {
  if (config.workersFile === null) throw new Error("BSTUDIO_WORKERS_FILE is not set");
  const workers = JSON.parse(await Deno.readTextFile(config.workersFile)) as { edition: string; path: string }[];
  const engines: Engine[] = [];
  for (const { edition, path } of workers) {
    if (edition !== "materials" && edition !== "quantum") throw new Error("unknown edition in the workers file");
    if (engines.some((e) => e.edition === edition)) throw new Error("edition listed twice in the workers file");
    const digest = `sha256:${await sha256Hex(await Deno.readFile(path))}`;
    const reply = await askCapabilities(path, config.workDir, options.timeoutMs ?? 10_000);
    engines.push({ edition, path, digest, engineVersion: reply.engine_version, features: reply.features });
    options.log?.({
      event: "engine_registered",
      edition,
      engine_version: reply.engine_version,
      digest: digest.slice(0, 19),
    });
  }
  const file: EnginesFile = { engines, slots: config.slots, engineMemoryMib: await engineMemoryMib() };
  const temp = `${config.dataDir}/engines.json.new`;
  await Deno.writeTextFile(temp, JSON.stringify(file));
  await Deno.chmod(temp, 0o644);
  await Deno.rename(temp, `${config.dataDir}/engines.json`);
  return engines;
}
