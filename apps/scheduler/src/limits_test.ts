import assert from "node:assert/strict";
import { CLEAN_SCANS, cleanScans, isGone, limitArgv, pidsRunningAs, reapSlot, runsAs, scanSlot, secureScratch, signal, slotId, spawnOptions } from "./limits.ts";
import { PROBE } from "../../../tests/backend/helpers/world.ts";

Deno.test("limitArgv is exactly the prlimit call", () => {
  assert.deepEqual(limitArgv({ memoryBudgetMib: 64, outputBytes: 1000, wallLimitS: 3600 }, ["w", "worker"]), [
    "/usr/bin/prlimit",
    "--as=603979776:603979776",
    "--fsize=1000:1000",
    "--cpu=3610:3615",
    "--nproc=64:64",
    "--core=0:0",
    "--",
    "w",
    "worker",
  ]);
});

const status = (state: string, uids: string, threads = 1) =>
  `Name:\tw\nState:\t${state}\nPid:\t7\nUid:\t${uids}\nGid:\t0\t0\t0\t0\nThreads:\t${threads}\n`;

Deno.test("runsAs sees the real, effective, saved and filesystem uid", () => {
  for (let at = 0; at < 4; at++) {
    const uids = [0, 0, 0, 0];
    uids[at] = 65532;
    assert.equal(runsAs(status("R (running)", uids.join("\t")), 65532), true, `uid field ${at}`);
  }
  assert.equal(runsAs(status("S (sleeping)", "0\t0\t0\t0"), 65532), false);
  assert.equal(runsAs(status("S (sleeping)", "65533\t65533\t65533\t65533"), 65532), false);
  assert.equal(runsAs(status("S (sleeping)", "655320\t655320\t655320\t655320"), 65532), false);
  assert.equal(runsAs("Name:\tw\n", 65532), false);
});

Deno.test("runsAs counts a zombie only while it has other threads", () => {
  const own = "65532\t65532\t65532\t65532";
  assert.equal(runsAs(status("Z (zombie)", own), 65532), false);
  assert.equal(runsAs(status("X (dead)", own), 65532), false);
  assert.equal(runsAs(status("Z (zombie)", own, 3), 65532), true);
});

Deno.test("isGone knows a vanished process and no other error", () => {
  assert.equal(isGone(new Deno.errors.NotFound("x")), true);
  assert.equal(isGone(new Error("No such process (os error 3): read")), true);
  assert.equal(isGone(new Error("Permission denied (os error 13)")), false);
  assert.equal(isGone(new Error("Input/output error (os error 5)")), false);
});

Deno.test("pidsRunningAs reads every numbered process and nothing else", async () => {
  const proc = await Deno.makeTempDir();
  try {
    for (const [name, uid] of [["12", 65532], ["13", 0], ["14", 65532], ["self", 65532]] as const) {
      await Deno.mkdir(`${proc}/${name}`);
      await Deno.writeTextFile(`${proc}/${name}/status`, status("R (running)", `${uid}\t${uid}\t${uid}\t${uid}`));
    }
    assert.equal((await scanSlot(65532, proc)).vanished, false);
    await Deno.mkdir(`${proc}/15`); // ended between the listing and the read
    assert.deepEqual([...await pidsRunningAs(65532, proc)].sort(), [12, 14]);
    assert.equal((await scanSlot(65532, proc)).vanished, true);
  } finally {
    await Deno.remove(proc, { recursive: true });
  }
});

Deno.test("only three scans in a row that found and lost nothing make a slot empty", () => {
  const clean = { pids: [], vanished: false };
  const killed = { pids: [12], vanished: false };
  const vanished = { pids: [], vanished: true };
  const zombie = "Name:\tw\nState:\tZ (zombie)\nUid:\t65532\t65532\t65532\t65532\nThreads:\t1\n";
  const onlyZombie = { pids: runsAs(zombie, 65532) ? [7] : [], vanished: false };
  const run = (scans: { pids: number[]; vanished: boolean }[]) => scans.reduce(cleanScans, 0);
  const table: [string, { pids: number[]; vanished: boolean }[], number][] = [
    ["clean x3", [clean, clean, clean], 3],
    ["two are not enough", [clean, clean], 2],
    ["something was killed", [clean, clean, killed], 0],
    ["something vanished", [clean, clean, vanished], 0],
    ["count starts again", [clean, vanished, clean, clean], 2],
    ["zombies do not count", [onlyZombie, onlyZombie, onlyZombie], 3],
  ];
  for (const [name, scans, expected] of table) assert.equal(run(scans), expected, name);
  assert.equal(CLEAN_SCANS, 3);
});

Deno.test("a zombie without a thread count is not a running process", () => {
  assert.equal(runsAs("State:\tZ (zombie)\nUid:\t65532\t65532\t65532\t65532\n", 65532), false);
});

Deno.test("a process that cannot be read is an error; one that is gone is not", async () => {
  const proc = await Deno.makeTempDir();
  try {
    signal(7, 65532, "SIGKILL", proc); // gone before the signal: nothing to do
    await Deno.mkdir(`${proc}/7/status`, { recursive: true }); // reading it fails, and not as "no such process"
    assert.throws(() => signal(7, 65532, "SIGKILL", proc), /os error 21/);
    assert.throws(() => scanSlot(65532, proc), /os error 21/);
  } finally {
    await Deno.remove(proc, { recursive: true });
  }
});

// The tests below need Linux, root and the engine image.

/** Runs `command` under the limits in a slot, with a work directory laid out as a run has it. */
async function inSlot(slot: number, command: string[], limits = { memoryBudgetMib: 64, outputBytes: 1 << 20, wallLimitS: 30 }) {
  const work = await Deno.makeTempDir({ dir: "/work" });
  await Deno.chmod(work, 0o750);
  await Deno.chown(work, 0, slotId(slot));
  for (const [name, owner, mode] of [["in", 0, 0o550], ["out", slotId(slot), 0o700]] as const) {
    await Deno.mkdir(`${work}/${name}`);
    await Deno.chown(`${work}/${name}`, owner, slotId(slot));
    await Deno.chmod(`${work}/${name}`, mode);
  }
  const argv = limitArgv(limits, command);
  const child = new Deno.Command(argv[0], { ...spawnOptions(slot, `${work}/out`), args: argv.slice(1) }).spawn();
  await child.stdin.close();
  const output = await child.output();
  const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
  return { work, code: output.code, signal: output.signal, stdout: text(output.stdout), stderr: text(output.stderr) };
}

Deno.test("linux: a worker has an empty environment and only its slot's ids", async () => {
  for (const slot of [0, 1]) {
    assert.equal((await inSlot(slot, ["/usr/bin/env"])).stdout, "");
    assert.equal((await inSlot(slot, ["/usr/bin/id", "-u"])).stdout.trim(), String(65532 + slot));
    assert.equal((await inSlot(slot, ["/usr/bin/id", "-G"])).stdout.trim(), String(65532 + slot));
    assert.match((await inSlot(slot, ["/bin/cat", "/proc/self/limits"])).stdout, /^Max processes +64 +64 /m);
  }
});

Deno.test("linux: only out/ is writable and the other slot's files are closed", async () => {
  await secureScratch("/work");
  const other = await inSlot(1, ["/bin/true"]);
  await Deno.writeTextFile(`${other.work}/in/config.json`, "{}");
  await Deno.chown(`${other.work}/in/config.json`, 0, slotId(1));
  await Deno.chmod(`${other.work}/in/config.json`, 0o440);
  const script = "for f in ../in/x /tmp/x /dev/shm/x /var/tmp/x x; do if echo 1 > $f; then echo $f; fi; done; " +
    `cat ${other.work}/in/config.json; ls /data && echo data`;
  assert.equal((await inSlot(0, ["/bin/sh", "-c", script])).stdout, "x\n");
});

Deno.test("linux: reapSlot leaves no process of the slot, also one that fights back", async () => {
  const started = performance.now();
  // Children that restart each other and ignore what they can.
  await inSlot(0, ["/bin/sh", "-c", "trap '' TERM HUP; for i in 1 2 3 4; do (while :; do sleep 30 & sleep 0.01; done) >/dev/null 2>&1 & done"]);
  await reapSlot(0);
  assert.deepEqual(await pidsRunningAs(slotId(0)), []);
  assert.ok(performance.now() - started < 4000);
});

Deno.test("linux: reapSlot ends a chain that forks and exits without pause", async () => {
  // Each shell starts the next one and leaves; four such chains at once.
  const link = 'c="$1"; sh -c "$c" x "$c" &';
  await inSlot(0, ["/bin/sh", "-c", `for i in 1 2 3 4; do sh -c "$1" x "$1" >/dev/null 2>&1 & done`, "x", link]);
  await reapSlot(0);
  for (let i = 0; i < 20; i++) {
    assert.deepEqual(await pidsRunningAs(slotId(0)), []);
    await new Promise((done) => setTimeout(done, 10));
  }
});

Deno.test("linux: reapSlot ends a process that ignores SIGTERM and keeps stopping the others", async () => {
  const bully = 'trap "" TERM HUP; sleep 60 & a=$!; sleep 60 & b=$!; while :; do kill -STOP $a $b; kill -CONT $a; done';
  await inSlot(0, ["/bin/sh", "-c", `sh -c '${bully}' >/dev/null 2>&1 &`]);
  assert.ok((await pidsRunningAs(slotId(0))).length > 0);
  await reapSlot(0);
  assert.deepEqual(await pidsRunningAs(slotId(0)), []);
});

Deno.test("linux: reapSlot of an empty slot, which follows every attempt, is quick", async () => {
  await reapSlot(0);
  const began = performance.now();
  for (let i = 0; i < 20; i++) await reapSlot(0);
  const each = (performance.now() - began) / 20;
  console.log(`reapSlot of an empty slot: ${each.toFixed(1)} ms`);
  assert.ok(each < 100, `${each} ms`);
});

Deno.test("linux: the CPU, memory and file size limits kill", async () => {
  const limits = { memoryBudgetMib: 1, outputBytes: 1 << 20, wallLimitS: 0 };
  assert.equal((await inSlot(0, ["/bin/sh", "-c", "while :; do :; done"], limits)).signal, "SIGXCPU");
  assert.notEqual((await inSlot(0, [PROBE, "probe", "alloc-unchecked", "--mib", "1024"], limits)).code, 0);
  const big = await inSlot(0, ["/bin/sh", "-c", "exec head -c 2M /dev/zero > f"], { ...limits, wallLimitS: 30 });
  assert.equal(big.signal, "SIGXFSZ");
});

Deno.test("linux: a slot that is not proven empty within the limit stays closed", async () => {
  const child = new Deno.Command("sleep", { args: ["60"], uid: slotId(1), gid: slotId(1) }).spawn();
  await assert.rejects(reapSlot(1, 0), /slot 1 is not proven empty: 1 processes/);
  await reapSlot(1);
  assert.equal((await child.status).signal, "SIGKILL");
});
