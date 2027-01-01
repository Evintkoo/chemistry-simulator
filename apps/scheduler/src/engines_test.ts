import assert from "node:assert/strict";
import { engineMemoryMib, parseMemoryMax, registerEngines } from "./engines.ts";
import { assertEvent } from "../../../tests/backend/helpers/logs.ts";
import { makeWorld, PROBE, type World } from "../../../tests/backend/helpers/world.ts";

Deno.test("parseMemoryMax reads a number of bytes; max is no limit", async () => {
  assert.equal(parseMemoryMax("4294967296\n"), 4096);
  assert.equal(parseMemoryMax("max\n"), null);
  const file = await Deno.makeTempFile();
  try {
    await Deno.writeTextFile(file, "1073741824\n");
    assert.equal(await engineMemoryMib(file), 1024);
    await Deno.writeTextFile(file, "max\n");
    assert.equal(await engineMemoryMib(file), Math.floor(Deno.systemMemoryInfo().total / 1048576));
  } finally {
    await Deno.remove(file);
  }
});

// The tests below need Linux, root, prlimit and the probe binary.

async function withWorld(run: (world: World) => Promise<void>): Promise<void> {
  const world = await makeWorld(import.meta.url);
  try {
    await run(world);
  } finally {
    await world.close();
  }
}

Deno.test("linux: engines.json has every field of each worker", () =>
  withWorld(async (world) => {
    const config = { ...world.config, workDir: "/work" };
    const engines = await registerEngines(config, { log: world.log });
    const sum = await new Deno.Command("sha256sum", { args: [PROBE] }).output();
    const digest = `sha256:${new TextDecoder().decode(sum.stdout).slice(0, 64)}`;
    const features = ["md", "mc", "relax", "analyze", "resume", "scf", "field"];
    assert.deepEqual(engines, [
      { edition: "materials", path: PROBE, digest, engineVersion: "0.1.0", features },
      { edition: "quantum", path: PROBE, digest, engineVersion: "0.1.0", features },
    ]);
    assert.deepEqual(JSON.parse(await Deno.readTextFile(`${world.dataDir}/engines.json`)), {
      engines,
      slots: 1,
      engineMemoryMib: await engineMemoryMib(),
    });
    assertEvent(world.lines, "engine_registered", { edition: "materials", digest: digest.slice(0, 19) });
  }));

Deno.test("linux: a missing, hanging or garbage worker stops start-up", () =>
  withWorld(async (world) => {
    const script = async (name: string, text: string) => {
      const path = `/work/${name}`;
      await Deno.writeTextFile(path, text);
      await Deno.chmod(path, 0o755);
      return path;
    };
    for (
      const path of [
        "/work/absent",
        await script("hangs", "#!/bin/sh\nexec sleep 60\n"),
        await script("garbage", "#!/bin/sh\necho garbage\n"),
      ]
    ) {
      await Deno.writeTextFile(world.env.BSTUDIO_WORKERS_FILE, JSON.stringify([{ edition: "materials", path }]));
      await assert.rejects(registerEngines({ ...world.config, workDir: "/work" }, { timeoutMs: 1000 }), path);
    }
  }));

Deno.test("the memory limit file may be absent; one that cannot be read is an error", async () => {
  const all = Math.floor(Deno.systemMemoryInfo().total / 1048576);
  assert.equal(await engineMemoryMib("/nowhere/memory.max"), all);
  await assert.rejects(engineMemoryMib(Deno.cwd()));
});

Deno.test("a workers file that is not given or names no edition of ours stops start-up", () =>
  withWorld(async (world) => {
    await assert.rejects(registerEngines({ ...world.config, workersFile: null }), /BSTUDIO_WORKERS_FILE/);
    await Deno.writeTextFile(world.env.BSTUDIO_WORKERS_FILE, JSON.stringify([{ edition: "biology", path: "/x" }]));
    await assert.rejects(registerEngines(world.config), /unknown edition/);
  }));

Deno.test("linux: an edition listed twice, a reply that is no capabilities and an unusable work folder", () =>
  withWorld(async (world) => {
    const workers = async (list: { edition: string; path: string }[]) =>
      await Deno.writeTextFile(world.env.BSTUDIO_WORKERS_FILE, JSON.stringify(list));
    const config = { ...world.config, workDir: "/work" };
    await workers([{ edition: "materials", path: PROBE }, { edition: "materials", path: PROBE }]);
    await assert.rejects(registerEngines(config), /listed twice/);

    const other = "/work/other-reply";
    await Deno.writeTextFile(other, `#!/bin/sh\necho '{"protocol":"1.0","type":"progress"}'\n`);
    await Deno.chmod(other, 0o755);
    await workers([{ edition: "materials", path: other }]);
    await assert.rejects(registerEngines(config, { timeoutMs: 1000 }), /not valid/);

    await workers([{ edition: "materials", path: PROBE }]);
    await assert.rejects(registerEngines({ ...world.config, workDir: world.env.BSTUDIO_WORKERS_FILE }));
  }));
